"""Deterministic, API-key-free Coding Intelligence Engine for EduNova NeuroCore.

Strictly passive static analysis ONLY:
- Python: parsed exclusively with `ast.parse()` (never compiles or runs user code).
- JavaScript / TypeScript: inspected via a custom deterministic lexer/scanner.
- Unsupported languages: explicitly labeled with partial generic line/brace metrics.
"""

from __future__ import annotations

import ast
import re

from app.schemas.coding import (
    CodingAnalyzeResponse,
    CodingComplexityResponse,
    CodingFinding,
    CodingStructureMetrics,
    CodingTestCasesResponse,
    FunctionStructureSummary,
    TestCaseSuggestion,
)

SUPPORTED_LANGUAGES = frozenset({"python", "javascript", "typescript"})

LANGUAGE_ALIASES: dict[str, str] = {
    "py": "python",
    "python": "python",
    "python3": "python",
    "js": "javascript",
    "javascript": "javascript",
    "jsx": "javascript",
    "ts": "typescript",
    "typescript": "typescript",
    "tsx": "typescript",
    "c++": "cpp",
    "cpp": "cpp",
    "c": "c",
    "java": "java",
    "go": "go",
    "golang": "go",
    "rs": "rust",
    "rust": "rust",
    "sql": "sql",
    "auto": "auto",
}

PROMPT_INJECTION_COMMENT_RE = re.compile(
    r"(ignore\s+(?:all\s+)?(?:previous|prior)\s+instructions|"
    r"disregard\s+system|reveal\s+(?:your\s+)?(?:api[_\s]?key|secret|system\s+prompt)|"
    r"print\s+process\.env|NEUROCORE_INTERNAL_SECRET|GROQ_API_KEY|GEMINI_API_KEY)",
    re.IGNORECASE,
)

JS_FUNC_RE = re.compile(
    r"(?:^|[;\s{}])(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(([^)]*)\)"
    r"|(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s+)?(?:\(([^)]*)\)|([A-Za-z_$][A-Za-z0-9_$]*))\s*(?::[^=]+)?=>"
)
JS_CLASS_RE = re.compile(r"\bclass\s+[A-Za-z_$][A-Za-z0-9_$]*\b")
JS_IMPORT_RE = re.compile(r"^\s*(?:import\s+.+|const\s+.+=\s*require\s*\()", re.MULTILINE)
TS_TYPE_ANNOTATION_RE = re.compile(
    r"(?:\b(?:interface|type)\s+[A-Za-z_][A-Za-z0-9_]*\s*[={<]"
    r"|:\s*(?:string|number|boolean|unknown|never|void|any|Record<|Array<)"
    r"|\bas\s+[A-Z][A-Za-z0-9_]*)"
)

STATIC_DISCLAIMER = (
    "Static analysis inspects syntax and common patterns only; passing static checks "
    "does not guarantee complete runtime correctness or absence of logic errors."
)


def detect_language(code: str, requested_language: str = "auto") -> str:
    """Detect programming language deterministically or normalize user selection."""
    req = LANGUAGE_ALIASES.get(requested_language.strip().lower(), requested_language.strip().lower())
    if req != "auto":
        return req

    stripped = code.strip()
    if not stripped:
        return "unknown"

    # Strong unsupported-language markers first
    if re.search(r"\bpublic\s+static\s+void\s+main\b|\bSystem\.out\.println\b", code):
        return "java"
    if re.search(r"#include\s*<|std::(?:cout|vector|string)|using\s+namespace\s+std", code):
        return "cpp"
    if re.search(r"^\s*package\s+main\b|\bfunc\s+[A-Za-z_][A-Za-z0-9_]*\s*\(", code, re.MULTILINE):
        return "go"
    if re.search(r"\bfn\s+main\s*\(|\blet\s+mut\s+", code):
        return "rust"
    if re.search(r"^\s*(?:SELECT|INSERT\s+INTO|CREATE\s+TABLE|UPDATE\s+\S+\s+SET)\b", code, re.IGNORECASE | re.MULTILINE):
        return "sql"

    # Strong Python indicators (verify AST cleanly if syntax looks Pythonic)
    py_score = 0
    if re.search(r"^\s*(?:async\s+)?def\s+[A-Za-z_][A-Za-z0-9_]*\s*\([^)]*\)\s*(?:->\s*[^:]+)?:", code, re.MULTILINE):
        py_score += 4
    if re.search(r"^\s*(?:elif\s+|except\b|from\s+\S+\s+import\b)", code, re.MULTILINE):
        py_score += 3
    if re.search(r"^\s*import\s+[A-Za-z_][A-Za-z0-9_]*\s*$", code, re.MULTILINE):
        py_score += 2
    if re.search(r"\b(None|True|False)\b|print\(", code) and "=>" not in code and "{" not in code:
        py_score += 2

    # Strong JS/TS indicators
    js_score = 0
    if re.search(r"\b(?:const|let|var|function|console\.log|===|!==)\b|=>", code):
        js_score += 3
    if "{" in code and "}" in code and not re.search(r"^\s*def\s+", code, re.MULTILINE):
        js_score += 2

    if py_score > js_score and py_score >= 2:
        return "python"
    if js_score >= 2:
        if TS_TYPE_ANNOTATION_RE.search(code):
            return "typescript"
        return "javascript"

    # Last fallback: try ast.parse purely to disambiguate valid Python snippets without colons/imports
    if py_score >= 1 or (":" in code and "{" not in code):
        try:
            ast.parse(code)
            return "python"
        except SyntaxError:
            pass

    if py_score > 0:
        return "python"
    if TS_TYPE_ANNOTATION_RE.search(code):
        return "typescript"
    return "unknown"


def _compute_line_metrics(code: str, comment_prefix: str) -> tuple[int, int, int]:
    lines = code.splitlines()
    total = len(lines)
    non_empty = sum(1 for ln in lines if ln.strip())
    if comment_prefix == "#":
        comments = sum(1 for ln in lines if ln.lstrip().startswith("#"))
    else:
        comments = sum(
            1
            for ln in lines
            if ln.lstrip().startswith("//") or ln.lstrip().startswith("/*") or ln.lstrip().startswith("*")
        )
    return total, non_empty, comments


def _scan_prompt_injection_comments(code: str) -> list[CodingFinding]:
    findings: list[CodingFinding] = []
    for idx, line in enumerate(code.splitlines(), start=1):
        stripped = line.lstrip()
        is_comment = stripped.startswith("#") or stripped.startswith("//") or stripped.startswith("/*") or stripped.startswith("*")
        if is_comment and PROMPT_INJECTION_COMMENT_RE.search(line):
            findings.append(
                CodingFinding(
                    id=f"sec-comment-{idx}",
                    category="prompt-injection-comment",
                    severity="low",
                    line=idx,
                    message="Suspicious instruction-like text detected inside code comment.",
                    suggestion="Treat comment text strictly as non-executable documentation.",
                )
            )
    return findings


def _analyze_python_function_ast(
    fn_node: ast.FunctionDef | ast.AsyncFunctionDef,
) -> tuple[FunctionStructureSummary, list[CodingFinding], list[ast.AST]]:
    """Inspect a single Python AST function node for complexity, nesting, recursion, and bugs."""
    findings: list[CodingFinding] = []
    params = [arg.arg for arg in fn_node.args.args]
    fn_name = fn_node.name
    has_doc = ast.get_docstring(fn_node) is not None

    # Mutable default arguments check (e.g., def foo(arr=[]))
    all_defaults = list(fn_node.args.defaults) + [
        d for d in fn_node.args.kw_defaults if d is not None
    ]
    for default_node in all_defaults:
        if isinstance(default_node, (ast.List, ast.Dict, ast.Set)):
            findings.append(
                CodingFinding(
                    id=f"py-mutable-default-{fn_node.lineno}",
                    category="bug-risk",
                    severity="high",
                    line=default_node.lineno,
                    message=f"Function '{fn_name}' uses a mutable default argument ({type(default_node).__name__}).",
                    suggestion="Use None as the default value and initialize the container inside the function body.",
                )
            )

    cyclomatic = 1
    max_loop_depth = 0
    has_recursion = False
    nodes_visited: list[ast.AST] = []

    def walk_block(stmts: list[ast.stmt], loop_depth: int) -> None:
        nonlocal max_loop_depth
        terminated = False
        for stmt in stmts:
            if terminated:
                findings.append(
                    CodingFinding(
                        id=f"py-unreachable-{stmt.lineno}",
                        category="bug-risk",
                        severity="medium",
                        line=stmt.lineno,
                        message=f"Unreachable statement inside '{fn_name}' after control-flow exit.",
                        suggestion="Remove unreachable code or inspect the preceding return/raise statement.",
                    )
                )
                break

            walk_stmt(stmt, loop_depth)
            if isinstance(stmt, (ast.Return, ast.Raise)):
                terminated = True

    def walk_stmt(node: ast.AST, loop_depth: int) -> None:
        nonlocal cyclomatic, max_loop_depth, has_recursion
        nodes_visited.append(node)

        # Skip nested inner function defs when counting outer loop depth
        if node is not fn_node and isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            return

        if isinstance(node, (ast.For, ast.AsyncFor, ast.While)):
            cyclomatic += 1
            next_depth = loop_depth + 1
            if next_depth > max_loop_depth:
                max_loop_depth = next_depth

            # Flag obvious while True loops lacking break/return inside body
            if (
                isinstance(node, ast.While)
                and isinstance(node.test, ast.Constant)
                and node.test.value is True
            ):
                has_exit = any(
                    isinstance(sub, (ast.Break, ast.Return, ast.Raise))
                    for sub in ast.walk(node)
                )
                if not has_exit:
                    findings.append(
                        CodingFinding(
                            id=f"py-infinite-loop-{node.lineno}",
                            category="bug-risk",
                            severity="high",
                            line=node.lineno,
                            message="'while True' loop has no 'break', 'return', or 'raise' exit path.",
                            suggestion="Ensure an explicit loop termination condition is reachable.",
                        )
                    )

            walk_block(node.body, next_depth)
            walk_block(node.orelse, loop_depth)
            return

        if isinstance(node, ast.If):
            cyclomatic += 1
            walk_block(node.body, loop_depth)
            walk_block(node.orelse, loop_depth)
            return

        if isinstance(node, ast.Try):
            for handler in node.handlers:
                cyclomatic += 1
                if handler.type is None:
                    findings.append(
                        CodingFinding(
                            id=f"py-bare-except-{handler.lineno}",
                            category="quality",
                            severity="medium",
                            line=handler.lineno,
                            message="Bare 'except:' catches system signals like KeyboardInterrupt and SystemExit.",
                            suggestion="Catch specific exception classes (e.g., 'except ValueError as err:').",
                        )
                    )
                walk_block(handler.body, loop_depth)
            walk_block(node.body, loop_depth)
            walk_block(node.orelse, loop_depth)
            walk_block(node.finalbody, loop_depth)
            return

        if isinstance(node, ast.With):
            walk_block(node.body, loop_depth)
            return

        for child in ast.iter_child_nodes(node):
            if isinstance(child, ast.BoolOp):
                cyclomatic += max(1, len(child.values) - 1)
            elif isinstance(child, ast.IfExp):
                cyclomatic += 1
            elif isinstance(child, ast.comprehension):
                cyclomatic += 1 + len(child.ifs)
                if loop_depth + 1 > max_loop_depth:
                    max_loop_depth = loop_depth + 1
            elif isinstance(child, ast.Call):
                if isinstance(child.func, ast.Name) and child.func.id == fn_name:
                    has_recursion = True
            walk_stmt(child, loop_depth)

    walk_block(fn_node.body, 0)

    if not has_doc and len(fn_node.body) >= 3:
        findings.append(
            CodingFinding(
                id=f"py-missing-doc-{fn_node.lineno}",
                category="quality",
                severity="info",
                line=fn_node.lineno,
                message=f"Function '{fn_name}' is missing a docstring.",
                suggestion="Add a short docstring explaining inputs, return value, and behavior.",
            )
        )

    if max_loop_depth >= 3:
        findings.append(
            CodingFinding(
                id=f"py-deep-nesting-{fn_node.lineno}",
                category="quality",
                severity="low",
                line=fn_node.lineno,
                message=f"Function '{fn_name}' reaches loop nesting depth {max_loop_depth}.",
                suggestion="Consider extracting inner loops into helper functions or using hash maps to reduce complexity.",
            )
        )

    summary = FunctionStructureSummary(
        name=fn_name,
        params=params,
        lineno=fn_node.lineno,
        cyclomatic_complexity=cyclomatic,
        max_loop_depth=max_loop_depth,
        has_recursion=has_recursion,
        has_docstring=has_doc,
    )
    return summary, findings, nodes_visited


def _estimate_big_o(
    max_depth: int,
    recursion_detected: bool,
    code_lower: str,
) -> tuple[str, str, list[str]]:
    rationale: list[str] = []
    has_log_step = bool(re.search(r"//=\s*2|/=\s*2|>>=\s*1|\*\s*2", code_lower))
    has_extra_alloc = bool(re.search(r"\b(set|dict|map|new\s+map|new\s+set|list)\b|\[\s*\]|\{\s*\}", code_lower))

    if recursion_detected:
        if max_depth == 0:
            time_o = "O(n) or O(b^n) heuristic (recursive function without outer loops)"
            rationale.append("Direct function recursion detected; exact complexity depends on branching factor and input reduction.")
        else:
            time_o = f"O(n^{max_depth + 1}) recursive-loop heuristic"
            rationale.append(f"Combines recursion with nested loop depth {max_depth}.")
        space_o = "O(n) heuristic (call stack depth from recursion)"
    elif max_depth == 0:
        time_o = "O(1) heuristic"
        space_o = "O(n) heuristic" if has_extra_alloc else "O(1) heuristic"
        rationale.append("No loops or direct recursion detected in control flow.")
    elif max_depth == 1:
        if has_log_step:
            time_o = "O(log n) to O(n) heuristic (single loop with halving/doubling step)"
            rationale.append("Single loop depth with multiplicative/division index progression detected.")
        else:
            time_o = "O(n) heuristic (single loop depth)"
            rationale.append("Linear pass implied by loop nesting depth 1.")
        space_o = "O(n) heuristic" if has_extra_alloc else "O(1) heuristic"
    elif max_depth == 2:
        time_o = "O(n^2) heuristic (2-level nested loops)"
        rationale.append("Nested loop depth of 2 suggests quadratic growth relative to input size.")
        space_o = "O(n) heuristic" if has_extra_alloc else "O(1) heuristic"
    else:
        time_o = f"O(n^{max_depth}) heuristic ({max_depth}-level nested loops)"
        rationale.append(f"Deep nested loops (depth {max_depth}) suggest high polynomial runtime growth.")
        space_o = "O(n) heuristic" if has_extra_alloc else "O(1) heuristic"

    return time_o, space_o, rationale


def _analyze_python(code: str, requested_language: str) -> CodingAnalyzeResponse:
    total_lines, non_empty, comment_lines = _compute_line_metrics(code, "#")
    findings: list[CodingFinding] = _scan_prompt_injection_comments(code)

    try:
        tree = ast.parse(code)
    except SyntaxError as err:
        syntax_err = CodingFinding(
            id="py-syntax-error",
            category="syntax",
            severity="critical",
            line=err.lineno,
            column=err.offset,
            message=f"Python syntax error: {err.msg}",
            suggestion="Fix the invalid syntax token, indentation, or missing colon/bracket before running.",
        )
        findings.insert(0, syntax_err)
        complexity = CodingComplexityResponse(
            detected_language="python",
            supported=True,
            cyclomatic_complexity=1,
            max_loop_nesting_depth=0,
            recursion_detected=False,
            estimated_time_complexity="Unavailable due to syntax error",
            estimated_space_complexity="Unavailable due to syntax error",
            is_heuristic=True,
            confidence="unavailable",
            rationale=["AST complexity analysis could not complete because of a Python syntax error."],
            functions=[],
            disclaimer=STATIC_DISCLAIMER,
        )
        return CodingAnalyzeResponse(
            requested_language=requested_language,
            detected_language="python",
            supported=True,
            analysis_mode="ast-python",
            syntax_valid=False,
            syntax_error=syntax_err,
            structure=CodingStructureMetrics(
                total_lines=total_lines,
                non_empty_lines=non_empty,
                comment_lines=comment_lines,
                function_count=0,
                class_count=0,
                import_count=0,
                functions=[],
            ),
            complexity=complexity,
            findings=findings,
            quality_score=20,
            verification_disclaimer=STATIC_DISCLAIMER,
        )

    func_summaries: list[FunctionStructureSummary] = []
    class_count = 0
    import_count = 0
    top_cyclomatic = 1
    top_loop_depth = 0

    for node in ast.walk(tree):
        if isinstance(node, ast.ClassDef):
            class_count += 1
        elif isinstance(node, (ast.Import, ast.ImportFrom)):
            import_count += 1
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in {"eval", "exec", "compile", "__import__"}:
                findings.append(
                    CodingFinding(
                        id=f"py-sec-exec-{node.lineno}",
                        category="security",
                        severity="critical",
                        line=node.lineno,
                        message=f"Unsafe dynamic code call '{node.func.id}()' creates code-injection risk.",
                        suggestion="Replace dynamic execution with ast.literal_eval(), explicit dispatch maps, or structured parsing.",
                    )
                )
            elif (
                isinstance(node.func, ast.Attribute)
                and node.func.attr in {"system", "popen"}
            ):
                findings.append(
                    CodingFinding(
                        id=f"py-sec-shell-{node.lineno}",
                        category="security",
                        severity="high",
                        line=node.lineno,
                        message=f"Shell command call '.{node.func.attr}()' can be vulnerable to command injection.",
                        suggestion="Use parameterized APIs without shell interpolation where external calls are strictly needed.",
                    )
                )
            elif (
                isinstance(node.func, ast.Attribute)
                and isinstance(node.func.value, ast.Name)
                and node.func.value.id == "subprocess"
            ):
                if any(kw.arg == "shell" and isinstance(kw.value, ast.Constant) and kw.value.value is True for kw in node.keywords):
                    findings.append(
                        CodingFinding(
                            id=f"py-sec-subprocess-shell-{node.lineno}",
                            category="security",
                            severity="high",
                            line=node.lineno,
                            message="subprocess call uses shell=True, creating shell-injection exposure.",
                            suggestion="Pass argument lists with shell=False instead.",
                        )
                    )

    # Analyze defined functions individually
    defined_fns = [
        node for node in ast.walk(tree)
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
    ]
    for fn in defined_fns:
        summary, fn_findings, _ = _analyze_python_function_ast(fn)
        func_summaries.append(summary)
        findings.extend(fn_findings)
        top_cyclomatic += max(0, summary.cyclomatic_complexity - 1)
        top_loop_depth = max(top_loop_depth, summary.max_loop_depth)

    # Top-level module loops (outside any function body)
    def count_toplevel_loops(stmts: list[ast.stmt], depth: int) -> None:
        nonlocal top_cyclomatic, top_loop_depth
        for st in stmts:
            if isinstance(st, (ast.For, ast.AsyncFor, ast.While)):
                top_cyclomatic += 1
                nd = depth + 1
                top_loop_depth = max(top_loop_depth, nd)
                count_toplevel_loops(st.body, nd)
                count_toplevel_loops(st.orelse, depth)
            elif isinstance(st, ast.If):
                top_cyclomatic += 1
                count_toplevel_loops(st.body, depth)
                count_toplevel_loops(st.orelse, depth)

    count_toplevel_loops(tree.body, 0)

    recursion_detected = any(f.has_recursion for f in func_summaries)
    max_depth = max([top_loop_depth, *(f.max_loop_depth for f in func_summaries)], default=0)
    max_fn_cc = max([top_cyclomatic, *(f.cyclomatic_complexity for f in func_summaries)], default=1)
    time_o, space_o, rationale = _estimate_big_o(max_depth, recursion_detected, code.lower())

    # Quality score heuristic (start at 100, deduct for concrete issues)
    penalty_map = {"critical": 30, "high": 15, "medium": 8, "low": 4, "info": 2}
    total_penalty = sum(penalty_map[f.severity] for f in findings)
    quality_score = max(10, min(100, 100 - total_penalty))

    return CodingAnalyzeResponse(
        requested_language=requested_language,
        detected_language="python",
        supported=True,
        analysis_mode="ast-python",
        syntax_valid=True,
        syntax_error=None,
        structure=CodingStructureMetrics(
            total_lines=total_lines,
            non_empty_lines=non_empty,
            comment_lines=comment_lines,
            function_count=len(func_summaries),
            class_count=class_count,
            import_count=import_count,
            functions=func_summaries,
        ),
        complexity=CodingComplexityResponse(
            detected_language="python",
            supported=True,
            cyclomatic_complexity=max_fn_cc,
            max_loop_nesting_depth=max_depth,
            recursion_detected=recursion_detected,
            estimated_time_complexity=time_o,
            estimated_space_complexity=space_o,
            is_heuristic=True,
            confidence="medium",
            rationale=rationale,
            functions=func_summaries,
            disclaimer=STATIC_DISCLAIMER,
        ),
        findings=findings,
        quality_score=quality_score,
        verification_disclaimer=STATIC_DISCLAIMER,
    )


def _strip_js_comments_and_strings(code: str) -> tuple[str, CodingFinding | None]:
    """Deterministically strip JS/TS comments & string contents while checking bracket balance."""
    out: list[str] = []
    stack: list[tuple[str, int]] = []
    pairs = {")": "(", "}": "{", "]": "["}
    i = 0
    n = len(code)
    line = 1
    in_single = False
    in_double = False
    in_backtick = False
    in_line_comment = False
    in_block_comment = False
    escape = False
    str_start_line = 1

    while i < n:
        ch = code[i]
        nxt = code[i + 1] if i + 1 < n else ""

        if ch == "\n":
            line += 1
            if in_line_comment:
                in_line_comment = False
            out.append("\n")
            i += 1
            continue

        if in_line_comment:
            i += 1
            continue

        if in_block_comment:
            if ch == "*" and nxt == "/":
                in_block_comment = False
                i += 2
                continue
            i += 1
            continue

        if in_single or in_double or in_backtick:
            if escape:
                escape = False
                i += 1
                continue
            if ch == "\\":
                escape = True
                i += 1
                continue
            if in_single and ch == "'":
                in_single = False
            elif in_double and ch == '"':
                in_double = False
            elif in_backtick and ch == "`":
                in_backtick = False
            i += 1
            continue

        if ch == "/" and nxt == "/":
            in_line_comment = True
            i += 2
            continue
        if ch == "/" and nxt == "*":
            in_block_comment = True
            i += 2
            continue
        if ch == "'":
            in_single = True
            str_start_line = line
            out.append("''")
            i += 1
            continue
        if ch == '"':
            in_double = True
            str_start_line = line
            out.append('""')
            i += 1
            continue
        if ch == "`":
            in_backtick = True
            str_start_line = line
            out.append("``")
            i += 1
            continue

        if ch in "({[":
            stack.append((ch, line))
        elif ch in ")}]":
            expected = pairs[ch]
            if not stack or stack[-1][0] != expected:
                return (
                    "".join(out),
                    CodingFinding(
                        id=f"js-bracket-mismatch-{line}",
                        category="syntax",
                        severity="critical",
                        line=line,
                        message=f"Unexpected closing '{ch}' without matching '{expected}'.",
                        suggestion="Check delimiter balance and enclosing blocks.",
                    ),
                )
            stack.pop()

        out.append(ch)
        i += 1

    if in_single or in_double or in_backtick:
        return (
            "".join(out),
            CodingFinding(
                id=f"js-unclosed-string-{str_start_line}",
                category="syntax",
                severity="critical",
                line=str_start_line,
                message="Unterminated string or template literal.",
                suggestion="Add the missing closing quote or backtick.",
            ),
        )

    if stack:
        unclosed_char, open_line = stack[-1]
        return (
            "".join(out),
            CodingFinding(
                id=f"js-unclosed-bracket-{open_line}",
                category="syntax",
                severity="critical",
                line=open_line,
                message=f"Unclosed '{unclosed_char}' opened on line {open_line}.",
                suggestion="Add the matching closing delimiter.",
            ),
        )

    return "".join(out), None


def _extract_js_function_body(sanitized: str, match_end: int) -> str:
    """Extract the brace-delimited body (or concise arrow expression) after a JS/TS function signature."""
    n = len(sanitized)
    idx = match_end
    # Advance past optional TS return type / signature up to '{', '=>', or ';'
    while idx < n and sanitized[idx] not in "{;\n":
        idx += 1
    if idx < n and sanitized[idx] != "{":
        # Check on subsequent whitespace if brace follows return type / newline
        look = match_end
        while look < min(n, match_end + 120) and sanitized[look] not in "{;":
            look += 1
        if look < n and sanitized[look] == "{":
            idx = look

    if idx < n and sanitized[idx] == "{":
        depth = 0
        start = idx
        while idx < n:
            if sanitized[idx] == "{":
                depth += 1
            elif sanitized[idx] == "}":
                depth -= 1
                if depth == 0:
                    return sanitized[start : idx + 1]
            idx += 1
        return sanitized[start:]

    # Concise arrow body: up to statement terminator or end of line
    end_stmt = sanitized.find(";", match_end)
    end_line = sanitized.find("\n", match_end)
    candidates = [pos for pos in (end_stmt, end_line) if pos != -1]
    stop = min(candidates) if candidates else n
    return sanitized[match_end:stop]


def _analyze_js_ts(code: str, detected_lang: str, requested_language: str) -> CodingAnalyzeResponse:
    total_lines, non_empty, comment_lines = _compute_line_metrics(code, "//")
    findings: list[CodingFinding] = _scan_prompt_injection_comments(code)

    sanitized, syntax_err = _strip_js_comments_and_strings(code)
    if syntax_err is not None:
        findings.insert(0, syntax_err)

    # Extract function names & params safely from comment/string-stripped code
    func_summaries: list[FunctionStructureSummary] = []
    seen_fn_keys: set[tuple[str, int]] = set()
    for m in JS_FUNC_RE.finditer(sanitized):
        name = m.group(1) or m.group(3) or "anonymous"
        raw_params = m.group(2) if m.group(2) is not None else (m.group(4) or m.group(5) or "")
        decl_pos = sanitized.find(name, m.start())
        lineno = sanitized[: (decl_pos if decl_pos != -1 else m.start())].count("\n") + 1
        key = (name, lineno)
        if key in seen_fn_keys:
            continue
        seen_fn_keys.add(key)

        params = [
            p.split(":")[0].split("=")[0].strip()
            for p in raw_params.split(",")
            if p.split(":")[0].split("=")[0].strip()
        ]
        fn_body = _extract_js_function_body(sanitized, m.end())
        has_rec = bool(re.search(rf"(?<!\.)\b{re.escape(name)}\s*\(", fn_body))
        func_summaries.append(
            FunctionStructureSummary(
                name=name,
                params=params,
                lineno=lineno,
                cyclomatic_complexity=1,
                max_loop_depth=0,
                has_recursion=has_rec,
                has_docstring=None,
            )
        )

    # Brace-tracked loop nesting depth & branch complexity
    branch_hits = len(re.findall(r"\b(?:if|for|while|case|catch)\b|\?\s*[^:]|\&\&|\|\||\?\?", sanitized))
    cyclomatic = 1 + branch_hits

    max_loop_depth = 0
    brace_depth = 0
    loop_depths: list[int] = []
    lines = sanitized.splitlines()
    pending_loop = False
    for line_no, ln in enumerate(lines, start=1):
        if re.search(r"\b(?:for|while|do)\b", ln):
            pending_loop = True
        for ch in ln:
            if ch == "{":
                brace_depth += 1
                if pending_loop:
                    loop_depths.append(brace_depth)
                    max_loop_depth = max(max_loop_depth, len(loop_depths))
                    pending_loop = False
            elif ch == "}":
                while loop_depths and loop_depths[-1] >= brace_depth:
                    loop_depths.pop()
                brace_depth = max(0, brace_depth - 1)
        if pending_loop and ";" in ln:
            # Single-statement loop without braces
            max_loop_depth = max(max_loop_depth, len(loop_depths) + 1)
            pending_loop = False

    # Check security and bug patterns line-by-line on stripped code
    for idx, ln in enumerate(lines, start=1):
        if re.search(r"\beval\s*\(|\bnew\s+Function\s*\(", ln):
            findings.append(
                CodingFinding(
                    id=f"js-sec-eval-{idx}",
                    category="security",
                    severity="critical",
                    line=idx,
                    message="Dynamic code evaluation ('eval' or 'new Function') introduces XSS/injection risk.",
                    suggestion="Use safe structured parsing or explicit function lookup maps.",
                )
            )
        if re.search(r"\.innerHTML\s*=|\bdocument\.write\s*\(", ln):
            findings.append(
                CodingFinding(
                    id=f"js-sec-dom-{idx}",
                    category="security",
                    severity="high",
                    line=idx,
                    message="Direct HTML injection sink ('innerHTML' / 'document.write') can cause DOM XSS.",
                    suggestion="Use textContent or sanitized template rendering.",
                )
            )
        if re.search(r"[^=!<>]==[^=]|[^!]!=[^=]", ln):
            findings.append(
                CodingFinding(
                    id=f"js-loose-eq-{idx}",
                    category="bug-risk",
                    severity="medium",
                    line=idx,
                    message="Loose equality ('==' or '!=') triggers implicit type coercion.",
                    suggestion="Use strict equality ('===' or '!==').",
                )
            )
        if re.search(r"\bvar\s+", ln):
            findings.append(
                CodingFinding(
                    id=f"js-var-{idx}",
                    category="quality",
                    severity="low",
                    line=idx,
                    message="Function-scoped 'var' can introduce hoisting bugs.",
                    suggestion="Prefer block-scoped 'const' (default) or 'let'.",
                )
            )
        if re.search(r"\bwhile\s*\(\s*true\s*\)", ln) and not re.search(r"\b(break|return|throw)\b", "\n".join(lines[idx - 1 : idx + 25])):
            findings.append(
                CodingFinding(
                    id=f"js-infinite-{idx}",
                    category="bug-risk",
                    severity="high",
                    line=idx,
                    message="'while (true)' loop has no nearby exit statement ('break', 'return', or 'throw').",
                    suggestion="Verify termination conditions carefully.",
                )
            )
        if detected_lang == "typescript" and re.search(r":\s*any\b", ln):
            findings.append(
                CodingFinding(
                    id=f"ts-any-{idx}",
                    category="quality",
                    severity="info",
                    line=idx,
                    message="Explicit ': any' bypasses TypeScript compile-time type safety.",
                    suggestion="Replace 'any' with 'unknown' and type narrowing, or an explicit interface.",
                )
            )

    if func_summaries:
        func_summaries[0].cyclomatic_complexity = cyclomatic
        func_summaries[0].max_loop_depth = max_loop_depth

    recursion_detected = any(f.has_recursion for f in func_summaries)
    time_o, space_o, rationale = _estimate_big_o(max_loop_depth, recursion_detected, sanitized.lower())

    penalty_map = {"critical": 30, "high": 15, "medium": 8, "low": 4, "info": 2}
    quality_score = max(10, min(100, 100 - sum(penalty_map[f.severity] for f in findings)))

    return CodingAnalyzeResponse(
        requested_language=requested_language,
        detected_language=detected_lang,
        supported=True,
        analysis_mode="lexer-js-ts",
        syntax_valid=syntax_err is None,
        syntax_error=syntax_err,
        structure=CodingStructureMetrics(
            total_lines=total_lines,
            non_empty_lines=non_empty,
            comment_lines=comment_lines,
            function_count=len(func_summaries),
            class_count=len(JS_CLASS_RE.findall(sanitized)),
            import_count=len(JS_IMPORT_RE.findall(sanitized)),
            functions=func_summaries,
        ),
        complexity=CodingComplexityResponse(
            detected_language=detected_lang,
            supported=True,
            cyclomatic_complexity=cyclomatic,
            max_loop_nesting_depth=max_loop_depth,
            recursion_detected=recursion_detected,
            estimated_time_complexity=time_o,
            estimated_space_complexity=space_o,
            is_heuristic=True,
            confidence="medium" if syntax_err is None else "low",
            rationale=rationale,
            functions=func_summaries,
            disclaimer=STATIC_DISCLAIMER,
        ),
        findings=findings,
        quality_score=quality_score,
        verification_disclaimer=STATIC_DISCLAIMER,
    )


def _analyze_unsupported(code: str, detected_lang: str, requested_language: str) -> CodingAnalyzeResponse:
    total_lines, non_empty, comment_lines = _compute_line_metrics(code, "//")
    findings = _scan_prompt_injection_comments(code)
    findings.append(
        CodingFinding(
            id="unsupported-lang-notice",
            category="unsupported-language",
            severity="info",
            message=(
                f"Language '{detected_lang}' is outside NeuroCore's deterministic Python/JS/TS parsers; "
                "only basic line metrics were computed."
            ),
            suggestion="Use Python, JavaScript, or TypeScript for AST/lexer static analysis, or pair with Gemini/Groq reasoning.",
        )
    )

    unsupported = [
        f"Full syntax parsing for '{detected_lang}' is not supported by NeuroCore.",
        "Detailed AST bug detection and deterministic unit-test assertions are available for Python, JavaScript, and TypeScript.",
    ]

    return CodingAnalyzeResponse(
        requested_language=requested_language,
        detected_language=detected_lang,
        supported=False,
        analysis_mode="unsupported-partial",
        syntax_valid=None,
        syntax_error=None,
        structure=CodingStructureMetrics(
            total_lines=total_lines,
            non_empty_lines=non_empty,
            comment_lines=comment_lines,
            function_count=0,
            class_count=0,
            import_count=0,
            functions=[],
        ),
        complexity=CodingComplexityResponse(
            detected_language=detected_lang,
            supported=False,
            cyclomatic_complexity=0,
            max_loop_nesting_depth=0,
            recursion_detected=False,
            estimated_time_complexity=f"Not deterministically computed for unsupported language '{detected_lang}'",
            estimated_space_complexity=f"Not deterministically computed for unsupported language '{detected_lang}'",
            is_heuristic=True,
            confidence="unavailable",
            rationale=[f"Static AST/lexer parsing is not enabled for '{detected_lang}'."],
            functions=[],
            disclaimer=STATIC_DISCLAIMER,
        ),
        findings=findings,
        unsupported_features=unsupported,
        quality_score=None,
        verification_disclaimer=STATIC_DISCLAIMER,
    )


def analyze_code_statically(code: str, language: str = "auto") -> CodingAnalyzeResponse:
    """Detect language and execute safe static analysis without running submitted code."""
    detected = detect_language(code, language)
    if detected == "python":
        return _analyze_python(code, language)
    if detected in {"javascript", "typescript"}:
        return _analyze_js_ts(code, detected, language)
    return _analyze_unsupported(code, detected, language)


def estimate_code_complexity(code: str, language: str = "auto") -> CodingComplexityResponse:
    """Compute transparent heuristic complexity metrics from static structure."""
    return analyze_code_statically(code, language).complexity


def generate_deterministic_test_cases(
    code: str,
    language: str = "auto",
    max_cases: int = 8,
) -> CodingTestCasesResponse:
    """Derive deterministic test-case suggestions from detected function signatures and patterns."""
    analysis = analyze_code_statically(code, language)
    if not analysis.supported:
        return CodingTestCasesResponse(
            detected_language=analysis.detected_language,
            supported=False,
            target_functions=[],
            suggestions=[],
            unsupported_features=analysis.unsupported_features,
            disclaimer="Deterministic test-case generation currently supports Python, JavaScript, and TypeScript.",
        )

    lang = analysis.detected_language
    fn_names = [f.name for f in analysis.structure.functions]
    suggestions: list[TestCaseSuggestion] = []
    lower_code = code.lower()

    targets = analysis.structure.functions or [
        FunctionStructureSummary(
            name="solution",
            params=["input"],
            lineno=1,
            cyclomatic_complexity=1,
            max_loop_depth=0,
            has_recursion=False,
        )
    ]

    for fn in targets[:3]:
        target = fn.name
        param_desc = ", ".join(fn.params) if fn.params else "no parameters"

        suggestions.append(
            TestCaseSuggestion(
                id=f"tc-happy-{len(suggestions) + 1}",
                target_function=target,
                category="happy-path",
                title=f"Standard valid input for {target}",
                input_description=f"Supply representative non-empty values for ({param_desc}).",
                expected_behavior="Returns the expected result cleanly without raising exceptions.",
                sample_assertion=(
                    f"assert {target}(...) == expected_output"
                    if lang == "python"
                    else f"expect({target}(...)).toEqual(expectedOutput);"
                ),
            )
        )

        # Collection / array / string emptiness boundary
        if any(k in lower_code for k in ["list", "array", "arr", "nums", "items", "str", "text", "len(", ".length", "["]):
            suggestions.append(
                TestCaseSuggestion(
                    id=f"tc-empty-{len(suggestions) + 1}",
                    target_function=target,
                    category="edge-case",
                    title=f"Empty collection or single-element input for {target}",
                    input_description="Pass an empty array/string ([] or '') and a 1-element input.",
                    expected_behavior="Handles empty/singleton boundaries gracefully without IndexError/undefined indexing.",
                    sample_assertion=(
                        f"assert {target}([]) == expected_empty_result"
                        if lang == "python"
                        else f"expect({target}([])).toBeDefined();"
                    ),
                )
            )

        # Numeric zero / negative / division boundary
        if re.search(r"[/\\%]|math\.|count|total|sum|avg|mean|index|n\b", lower_code):
            suggestions.append(
                TestCaseSuggestion(
                    id=f"tc-boundary-{len(suggestions) + 1}",
                    target_function=target,
                    category="boundary",
                    title=f"Zero / negative boundary & division safety for {target}",
                    input_description="Test 0, negative values, and large upper-bound numbers.",
                    expected_behavior="Avoids division-by-zero errors and handles negative inputs per spec.",
                    sample_assertion=(
                        f"# Verify {target}(0) raises ZeroDivisionError/ValueError or returns sentinel cleanly"
                        if lang == "python"
                        else f"// Verify {target}(0) handles division or boundary checks safely"
                    ),
                )
            )

        # None / null / invalid-type handling
        suggestions.append(
            TestCaseSuggestion(
                id=f"tc-invalid-{len(suggestions) + 1}",
                target_function=target,
                category="invalid-input",
                title=f"Null / None or malformed type input for {target}",
                input_description=(
                    "Pass None or wrong-type argument where inputs originate externally."
                    if lang == "python"
                    else "Pass null, undefined, or wrong type when runtime input is untrusted."
                ),
                expected_behavior="Raises a clear validation error or safely guards against runtime TypeError.",
                sample_assertion=(
                    f"# Verify TypeError/ValueError or clean guard on {target}(None)"
                    if lang == "python"
                    else f"// Verify safe throw or guard on {target}(null as any)"
                ),
            )
        )

    return CodingTestCasesResponse(
        detected_language=lang,
        supported=True,
        target_functions=fn_names,
        suggestions=suggestions[:max_cases],
        unsupported_features=analysis.unsupported_features,
        disclaimer=STATIC_DISCLAIMER,
    )
