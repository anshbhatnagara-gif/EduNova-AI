"""Deterministic Math Engine using AST whitelisting + SymPy (no eval/exec)."""

from __future__ import annotations

import ast
from collections.abc import Callable
import re

import sympy as sp

from app.schemas.engines import MathRequest, MathResponse

MAX_EXPRESSION_CHARS = 250
MAX_AST_NODES = 80
MAX_AST_DEPTH = 16
MAX_VARIABLES = 6
MAX_EXPONENT_MAGNITUDE = 100
MAX_FACTORIAL_ARG = 50

ALLOWED_CHARS_PATTERN = re.compile(r"^[A-Za-z0-9_+\-*/^()=.,\s]+$")
FORBIDDEN_TOKENS = ("__", "import", "lambda", "eval", "exec", "open", "os", "sys")

CONSTANTS: dict[str, sp.Expr] = {
    "pi": sp.pi,
    "e": sp.E,
}

SAFE_FUNCTIONS: dict[str, tuple[Callable[..., sp.Expr], int, int]] = {
    "sqrt": (sp.sqrt, 1, 1),
    "abs": (sp.Abs, 1, 1),
    "sin": (sp.sin, 1, 1),
    "cos": (sp.cos, 1, 1),
    "tan": (sp.tan, 1, 1),
    "asin": (sp.asin, 1, 1),
    "acos": (sp.acos, 1, 1),
    "atan": (sp.atan, 1, 1),
    "log": (sp.log, 1, 2),
    "ln": (sp.log, 1, 1),
    "exp": (sp.exp, 1, 1),
    "floor": (sp.floor, 1, 1),
    "ceiling": (sp.ceiling, 1, 1),
    "factorial": (sp.factorial, 1, 1),
}


class MathValidationError(ValueError):
    """Raised when a math expression fails safety, syntax, or domain validation."""


def _insert_implicit_multiplication(expr: str) -> str:
    """Safely expand common algebraic implicit multiplication such as 2x -> 2*x."""
    # Insert '*' between number and non-scientific identifier/paren (preserve 1e-5, 1e+3)
    def _num_then_ident(match: re.Match[str]) -> str:
        num = match.group(1)
        rest = match.group(2)
        if rest in ("e", "E"):
            # Scientific notation handled by not splitting 1e+5 / 1e-5 / 1e5
            after = match.string[match.end() :]
            if re.match(r"^[+-]?\d", after):
                return f"{num}{rest}"
        return f"{num}*{rest}"

    out = re.sub(r"(\d+(?:\.\d+)?)\s*([A-Za-z(])", _num_then_ident, expr)
    out = re.sub(r"\)\s*\(", ")*(", out)
    out = re.sub(r"\)\s*([A-Za-z0-9])", r")*\1", out)
    return out


def _prepare_syntax(raw: str) -> str:
    trimmed = raw.strip()
    if not trimmed:
        raise MathValidationError("Expression cannot be empty.")
    if len(trimmed) > MAX_EXPRESSION_CHARS:
        raise MathValidationError(
            f"Expression exceeds maximum length of {MAX_EXPRESSION_CHARS} characters."
        )
    if not ALLOWED_CHARS_PATTERN.match(trimmed):
        raise MathValidationError("Expression contains unsupported characters.")

    lowered = trimmed.lower()
    for forbidden in FORBIDDEN_TOKENS:
        if re.search(rf"\b{re.escape(forbidden)}\b", lowered) or "__" in lowered:
            raise MathValidationError("Unsupported keyword or identifier in expression.")

    normalized = trimmed.replace("^", "**")
    return _insert_implicit_multiplication(normalized)


def _ast_to_sympy(
    node: ast.AST,
    variables_seen: set[str],
    state: dict[str, int],
    depth: int = 0,
) -> sp.Expr:
    state["nodes"] += 1
    if state["nodes"] > MAX_AST_NODES:
        raise MathValidationError("Expression is too complex.")
    if depth > MAX_AST_DEPTH:
        raise MathValidationError("Expression nesting exceeds allowed depth.")

    if isinstance(node, ast.Expression):
        return _ast_to_sympy(node.body, variables_seen, state, depth + 1)

    if isinstance(node, ast.Constant):
        if isinstance(node.value, bool) or not isinstance(node.value, (int, float)):
            raise MathValidationError("Only numeric constants are supported.")
        text_val = repr(node.value)
        if len(text_val) > 32:
            raise MathValidationError("Numeric literal exceeds precision limit.")
        if isinstance(node.value, int):
            return sp.Integer(node.value)
        return sp.Rational(str(node.value))

    if isinstance(node, ast.Name):
        ident = node.id
        if ident in CONSTANTS:
            return CONSTANTS[ident]
        if ident in SAFE_FUNCTIONS:
            raise MathValidationError(
                f"Function '{ident}' must be called with parentheses."
            )
        variables_seen.add(ident)
        if len(variables_seen) > MAX_VARIABLES:
            raise MathValidationError(
                f"Too many distinct variables (max {MAX_VARIABLES})."
            )
        return sp.Symbol(ident, real=True)

    if isinstance(node, ast.UnaryOp):
        operand = _ast_to_sympy(node.operand, variables_seen, state, depth + 1)
        if isinstance(node.op, ast.UAdd):
            return operand
        if isinstance(node.op, ast.USub):
            return -operand
        raise MathValidationError("Unsupported unary operator.")

    if isinstance(node, ast.BinOp):
        left = _ast_to_sympy(node.left, variables_seen, state, depth + 1)
        right = _ast_to_sympy(node.right, variables_seen, state, depth + 1)

        if isinstance(node.op, ast.Add):
            return left + right
        if isinstance(node.op, ast.Sub):
            return left - right
        if isinstance(node.op, ast.Mult):
            return left * right
        if isinstance(node.op, ast.Div):
            if right == 0:
                raise MathValidationError("Division by zero is undefined.")
            return left / right
        if isinstance(node.op, ast.FloorDiv):
            if right == 0:
                raise MathValidationError("Division by zero is undefined.")
            return sp.floor(left / right)
        if isinstance(node.op, ast.Mod):
            if right == 0:
                raise MathValidationError("Modulo by zero is undefined.")
            return sp.Mod(left, right)
        if isinstance(node.op, ast.Pow):
            if right.is_number:
                try:
                    exp_mag = abs(float(right.evalf()))
                except (TypeError, ValueError, OverflowError):
                    exp_mag = None
                if exp_mag is not None and exp_mag > MAX_EXPONENT_MAGNITUDE:
                    raise MathValidationError(
                        f"Exponent magnitude cannot exceed {MAX_EXPONENT_MAGNITUDE}."
                    )
            return left**right

        raise MathValidationError("Unsupported binary operator.")

    if isinstance(node, ast.Call):
        if node.keywords:
            raise MathValidationError("Keyword arguments are not supported.")
        if not isinstance(node.func, ast.Name):
            raise MathValidationError("Dynamic function calls are not supported.")
        func_name = node.func.id
        if func_name not in SAFE_FUNCTIONS:
            raise MathValidationError(f"Unsupported function '{func_name}'.")
        fn, min_args, max_args = SAFE_FUNCTIONS[func_name]
        if not (min_args <= len(node.args) <= max_args):
            raise MathValidationError(
                f"Function '{func_name}' expects {min_args} to {max_args} argument(s)."
            )
        parsed_args = [
            _ast_to_sympy(arg, variables_seen, state, depth + 1)
            for arg in node.args
        ]
        if func_name == "factorial" and parsed_args[0].is_number:
            val = float(parsed_args[0].evalf())
            if val < 0 or not parsed_args[0].is_Integer or val > MAX_FACTORIAL_ARG:
                raise MathValidationError(
                    f"factorial() requires a non-negative integer <= {MAX_FACTORIAL_ARG}."
                )
        return fn(*parsed_args)

    raise MathValidationError("Unsupported expression syntax.")


def _parse_safe_sympy_expr(
    raw_piece: str,
    variables_seen: set[str],
) -> tuple[sp.Expr, str]:
    prepared = _prepare_syntax(raw_piece)
    try:
        tree = ast.parse(prepared, mode="eval")
    except SyntaxError as exc:
        raise MathValidationError(f"Invalid mathematical syntax: {exc.msg}.") from exc

    expr = _ast_to_sympy(tree, variables_seen, {"nodes": 0}, 0)
    return expr, prepared


def process_math_request(request: MathRequest) -> MathResponse:
    """Safely evaluate, simplify, or solve mathematical expressions via SymPy AST."""
    variables_seen: set[str] = set()
    raw_expr = request.expression.strip()

    if "=" in raw_expr:
        if request.operation != "solve":
            raise MathValidationError(
                "Equations containing '=' require operation='solve'."
            )
        sides = raw_expr.split("=")
        if len(sides) != 2 or not sides[0].strip() or not sides[1].strip():
            raise MathValidationError(
                "Equation must contain exactly one '=' with left and right expressions."
            )
        lhs_expr, lhs_norm = _parse_safe_sympy_expr(sides[0], variables_seen)
        rhs_expr, rhs_norm = _parse_safe_sympy_expr(sides[1], variables_seen)
        sympy_expr = lhs_expr - rhs_expr
        normalized = f"{lhs_norm} = {rhs_norm}"
    else:
        sympy_expr, normalized = _parse_safe_sympy_expr(raw_expr, variables_seen)

    free_vars = sorted(str(sym) for sym in sympy_expr.free_symbols)

    if sympy_expr.has(sp.zoo, sp.nan):
        raise MathValidationError("Expression evaluates to an undefined value.")

    if request.operation == "evaluate":
        if free_vars:
            raise MathValidationError(
                "Numeric evaluation requires no unbound variables; use 'simplify' or 'solve'."
            )
        simplified = sp.simplify(sympy_expr)
        if simplified.has(sp.zoo, sp.nan):
            raise MathValidationError("Expression evaluates to an undefined value.")
        numeric_eval = simplified.evalf()
        if not numeric_eval.is_real:
            raise MathValidationError(
                "Expression does not evaluate to a real number."
            )
        return MathResponse(
            operation="evaluate",
            input_expression=raw_expr,
            normalized_expression=normalized,
            result=str(simplified),
            numeric_value=round(float(numeric_eval), 10),
            solutions=[],
            variables=[],
        )

    if request.operation == "simplify":
        simplified = sp.simplify(sympy_expr)
        if simplified.has(sp.zoo, sp.nan):
            raise MathValidationError("Expression simplifies to an undefined value.")
        numeric_val: float | None = None
        if not simplified.free_symbols:
            evaled = simplified.evalf()
            if evaled.is_real:
                numeric_val = round(float(evaled), 10)
        return MathResponse(
            operation="simplify",
            input_expression=raw_expr,
            normalized_expression=normalized,
            result=str(simplified),
            numeric_value=numeric_val,
            solutions=[],
            variables=free_vars,
        )

    # operation == "solve"
    target = sp.Symbol(request.variable, real=True)
    if target not in sympy_expr.free_symbols:
        if not sympy_expr.free_symbols:
            raise MathValidationError(
                f"Cannot solve for '{request.variable}': no equation variables present."
            )
        # Fall back to the first present symbol only if requested symbol absent?
        # Clear validation prevents silent wrong-variable solving.
        raise MathValidationError(
            f"Target variable '{request.variable}' was not found in expression."
        )

    raw_solutions = sp.solve(sympy_expr, target)
    solutions_text = [str(sp.simplify(sol)) for sol in raw_solutions]

    return MathResponse(
        operation="solve",
        input_expression=raw_expr,
        normalized_expression=normalized,
        result=", ".join(solutions_text) if solutions_text else "No solutions",
        numeric_value=None,
        solutions=solutions_text,
        variables=free_vars,
    )
