from app.engines.bm25_engine import rank_passages_bm25
from app.schemas.engines import Bm25SearchRequest, DocumentPassage


def test_bm25_ranks_most_relevant_pdf_passages_first() -> None:
    passages = [
        DocumentPassage(
            id="p1-c0",
            page_number=1,
            text="History of ancient Roman architecture and aqueduct engineering.",
            metadata={"chapter": 1},
        ),
        DocumentPassage(
            id="p2-c0",
            page_number=2,
            text=(
                "Photosynthesis converts solar energy into glucose inside chloroplasts. "
                "Chlorophyll molecules inside thylakoid membranes absorb light."
            ),
            metadata={"chapter": 2},
        ),
        DocumentPassage(
            id="p3-c0",
            page_number=3,
            text="Mitochondria carry out cellular respiration to produce ATP from glucose.",
            metadata={"chapter": 2},
        ),
    ]

    result = rank_passages_bm25(
        Bm25SearchRequest(
            query="How do chloroplasts perform photosynthesis with chlorophyll?",
            passages=passages,
            top_k=2,
        )
    )

    assert result.total_passages_indexed == 3
    assert len(result.results) == 1
    top = result.results[0]
    assert top.id == "p2-c0"
    assert top.page_number == 2
    assert top.score > 0
    assert set(top.matched_terms) == {"chloroplasts", "photosynthesis", "chlorophyll"}


def test_bm25_supports_hindi_devanagari_passages_and_bounds() -> None:
    passages = [
        DocumentPassage(
            id="hi-1",
            page_number=1,
            text="प्रकाश संश्लेषण क्लोरोप्लास्ट में होता है और ग्लूकोज बनाता है।",
        ),
        DocumentPassage(
            id="hi-2",
            page_number=2,
            text="माइटोकॉन्ड्रिया कोशिका में एटीपी ऊर्जा का निर्माण करता है।",
        ),
    ]

    result = rank_passages_bm25(
        Bm25SearchRequest(query="क्लोरोप्लास्ट प्रकाश संश्लेषण", passages=passages, top_k=5)
    )
    assert len(result.results) == 1
    assert result.results[0].id == "hi-1"


def test_bm25_strips_hindi_punctuation_and_ignores_stopwords_for_offtopic() -> None:
    passages = [
        DocumentPassage(
            id="hi-danda",
            page_number=1,
            text="कोशिका में माइटोकॉन्ड्रिया ऊर्जा बनाता है। ग्लूकोज का उपयोग होता है।",
        ),
        DocumentPassage(
            id="en-bio",
            page_number=2,
            text="The cell produces chemical energy inside mitochondria.",
        ),
    ]

    # Trailing Devanagari danda (।) attached to token must still match clean query term
    matched = rank_passages_bm25(
        Bm25SearchRequest(query="कोशिका ऊर्जा का कार्य क्या है?", passages=passages, top_k=5)
    )
    assert len(matched.results) == 1
    assert matched.results[0].id == "hi-danda"

    # Off-topic query sharing only Hindi/English stopwords ('क्या', 'है', 'the') returns no results
    unrelated_hi = rank_passages_bm25(
        Bm25SearchRequest(query="ब्लॉकचेन तकनीक क्या है?", passages=passages, top_k=5)
    )
    assert unrelated_hi.results == []

    unrelated_en = rank_passages_bm25(
        Bm25SearchRequest(query="Who won the football championship?", passages=passages, top_k=5)
    )
    assert unrelated_en.results == []
