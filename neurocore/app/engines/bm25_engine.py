"""Lightweight pure-Python Okapi BM25 passage retrieval engine."""

from __future__ import annotations

from collections import Counter
import math
import re
import unicodedata

from app.schemas.engines import (
    Bm25ScoredPassage,
    Bm25SearchRequest,
    Bm25SearchResponse,
)

# Keeps Latin/numeric words intact and keeps Devanagari words + vowel matras unbroken,
# while excluding Devanagari punctuation (danda ।, double danda ॥, abbreviation sign ॰).
TOKEN_PATTERN = re.compile(
    r"[a-z0-9_]+|[\u0900-\u0963\u0966-\u096F\u0971-\u097F]+",
    re.IGNORECASE,
)

STOPWORDS = frozenset(
    {
        # English stopwords
        "the",
        "is",
        "are",
        "was",
        "were",
        "am",
        "be",
        "been",
        "being",
        "a",
        "an",
        "and",
        "or",
        "of",
        "to",
        "in",
        "on",
        "for",
        "with",
        "from",
        "about",
        "what",
        "which",
        "who",
        "whom",
        "how",
        "why",
        "when",
        "where",
        "this",
        "that",
        "these",
        "those",
        "it",
        "its",
        "as",
        "by",
        "at",
        "does",
        "do",
        "did",
        "can",
        "could",
        "would",
        "should",
        "explain",
        "describe",
        "please",
        "tell",
        "pdf",
        "document",
        "page",
        "pages",
        "via",
        "using",
        "use",
        "used",
        "has",
        "have",
        "had",
        "but",
        "not",
        "more",
        "very",
        "into",
        "than",
        "then",
        "also",
        "only",
        "their",
        "there",
        # Hindi function & question words
        "क्या",
        "कौन",
        "कब",
        "कहाँ",
        "कहा",
        "कैसे",
        "क्यों",
        "किसे",
        "किस",
        "किसने",
        "है",
        "हैं",
        "था",
        "थे",
        "थी",
        "थीं",
        "हूं",
        "हूँ",
        "होता",
        "होती",
        "होते",
        "होगा",
        "होंगे",
        "का",
        "की",
        "के",
        "को",
        "से",
        "में",
        "पर",
        "और",
        "या",
        "यह",
        "वह",
        "ये",
        "वे",
        "इस",
        "उस",
        "एक",
        "ने",
        "ही",
        "भी",
        "तो",
        "कर",
        "करता",
        "करती",
        "करते",
        "करना",
        "होना",
        "जाता",
        "जाती",
        "लिए",
        "बारे",
        "बताएं",
        "बताएँ",
        "बताओ",
        "समझाएं",
        "समझाएँ",
        "लिखें",
        "दें",
        "दिया",
        "गया",
    }
)


def tokenize_text(text: str, remove_stopwords: bool = True) -> list[str]:
    """Tokenize English, numeric, and Devanagari text cleanly into search terms."""
    normalized = unicodedata.normalize("NFC", text).lower()
    tokens = TOKEN_PATTERN.findall(normalized)
    cleaned: list[str] = []
    for tok in tokens:
        if len(tok) < 2 and not tok.isdigit():
            continue
        if remove_stopwords and tok in STOPWORDS:
            continue
        cleaned.append(tok)
    return cleaned


def rank_passages_bm25(request: Bm25SearchRequest) -> Bm25SearchResponse:
    """Score and rank document passages against a search query using Okapi BM25."""
    query_tokens_raw = tokenize_text(request.query, remove_stopwords=True)
    # Keep empty when a query consists solely of stopwords so interrogatives alone
    # cannot falsely match unrelated passages.
    query_tokens = list(dict.fromkeys(query_tokens_raw))
    passages = request.passages
    total_docs = len(passages)

    if not query_tokens:
        return Bm25SearchResponse(
            query=request.query.strip(),
            query_tokens=[],
            total_passages_indexed=total_docs,
            results=[],
        )

    tokenized_docs: list[Counter[str]] = []
    doc_lengths: list[int] = []
    doc_freq: Counter[str] = Counter()

    for passage in passages:
        tokens = tokenize_text(passage.text, remove_stopwords=True)
        counts = Counter(tokens)
        tokenized_docs.append(counts)
        doc_lengths.append(len(tokens))
        for term in counts.keys():
            doc_freq[term] += 1

    avg_dl = sum(doc_lengths) / total_docs if total_docs > 0 else 1.0
    avg_dl = max(avg_dl, 1.0)

    k1 = request.k1
    b = request.b

    # Non-negative BM25 IDF variant suited for small-to-medium PDF corpora
    idf_map: dict[str, float] = {}
    for term in query_tokens:
        df = doc_freq.get(term, 0)
        idf_map[term] = math.log(((total_docs - df + 0.5) / (df + 0.5)) + 1.0)

    scored: list[tuple[float, int, list[str]]] = []
    for idx, doc_counts in enumerate(tokenized_docs):
        dl = doc_lengths[idx]
        if dl == 0:
            continue

        score = 0.0
        matched_terms: list[str] = []
        norm = 1.0 - b + b * (dl / avg_dl)

        for term in query_tokens:
            tf = doc_counts.get(term, 0)
            if tf <= 0:
                continue
            matched_terms.append(term)
            numerator = tf * (k1 + 1.0)
            denominator = tf + k1 * norm
            score += idf_map[term] * (numerator / denominator)

        if score > request.min_score and matched_terms:
            scored.append((round(score, 6), idx, matched_terms))

    scored.sort(key=lambda item: (-item[0], item[1]))
    top_scored = scored[: request.top_k]

    results = [
        Bm25ScoredPassage(
            id=passages[idx].id,
            text=passages[idx].text,
            page_number=passages[idx].page_number,
            score=score,
            matched_terms=matched_terms,
            metadata=passages[idx].metadata,
        )
        for score, idx, matched_terms in top_scored
    ]

    return Bm25SearchResponse(
        query=request.query.strip(),
        query_tokens=query_tokens,
        total_passages_indexed=total_docs,
        results=results,
    )
