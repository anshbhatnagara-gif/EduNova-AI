from fastapi import APIRouter, Depends

from app.dependencies.auth import verify_internal_secret
from app.engines.bm25_engine import rank_passages_bm25
from app.schemas.engines import Bm25SearchRequest, Bm25SearchResponse

router = APIRouter(
    prefix="/internal/v1/retrieval",
    tags=["BM25 Retrieval Engine"],
    dependencies=[Depends(verify_internal_secret)],
)


@router.post("/rank", response_model=Bm25SearchResponse)
def rank_retrieval_passages(payload: Bm25SearchRequest) -> Bm25SearchResponse:
    """Score and rank document passages against a search query via BM25."""
    return rank_passages_bm25(payload)
