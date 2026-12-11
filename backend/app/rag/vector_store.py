"""FAISS + FastEmbed vector database store for website-specific RAG."""

from datetime import datetime, timezone
from functools import lru_cache
import json
from pathlib import Path
from typing import Any, Dict, List

import faiss
from fastembed import TextEmbedding
import numpy as np

from app.config import get_settings
from app.rag.collector import KnowledgeChunk, collect_website_documents


@lru_cache(maxsize=2)
def get_embedding_model(model_name: str) -> TextEmbedding:
    """Load and cache the FastEmbed ONNX embedding model."""
    # threads=1 keeps ONNX Runtime's memory small enough for 512 MB hosts (e.g. Render free plan)
    return TextEmbedding(model_name=model_name, threads=1)


class WebsiteVectorStore:
    """Persistent FAISS IndexFlatIP store backed by FastEmbed dense embeddings."""

    def __init__(self, index_dir: Path | None = None, model_name: str | None = None) -> None:
        settings = get_settings()
        self.index_dir = Path(index_dir or settings.rag_index_dir).resolve()
        self.model_name = model_name or settings.rag_embedding_model
        self.index_file = self.index_dir / "index.faiss"
        self.chunks_file = self.index_dir / "chunks.json"
        self.manifest_file = self.index_dir / "manifest.json"
        self.index: faiss.IndexFlatIP | None = None
        self.chunks: List[Dict[str, Any]] = []
        self.manifest: Dict[str, Any] = {}

    def _embed_texts(self, texts: List[str]) -> np.ndarray:
        model = get_embedding_model(self.model_name)
        # Small batches: one large padded batch needs several hundred MB of RAM
        vectors = list(model.embed(texts, batch_size=4))
        arr = np.asarray(vectors, dtype=np.float32)
        if arr.ndim == 1:
            arr = arr.reshape(1, -1)
        faiss.normalize_L2(arr)
        return arr

    def ensure_ready(self, force_reindex: bool = False) -> Dict[str, Any]:
        """Build or load the FAISS index, automatically rebuilding if source files changed."""
        self.index_dir.mkdir(parents=True, exist_ok=True)
        collected_chunks, source_hash = collect_website_documents()

        if (
            not force_reindex
            and self.index_file.exists()
            and self.chunks_file.exists()
            and self.manifest_file.exists()
        ):
            manifest = json.loads(self.manifest_file.read_text(encoding="utf-8"))
            if (
                manifest.get("source_hash") == source_hash
                and manifest.get("model_name") == self.model_name
            ):
                self.index = faiss.read_index(str(self.index_file))
                self.chunks = json.loads(self.chunks_file.read_text(encoding="utf-8"))
                self.manifest = manifest
                return self.manifest

        return self.rebuild(collected_chunks, source_hash)

    def rebuild(self, chunks: List[KnowledgeChunk] | None = None, source_hash: str | None = None) -> Dict[str, Any]:
        """Recompute embeddings for all website chunks and persist FAISS index to disk."""
        if chunks is None or source_hash is None:
            chunks, source_hash = collect_website_documents()

        self.index_dir.mkdir(parents=True, exist_ok=True)
        texts = [c.text for c in chunks]
        embeddings = self._embed_texts(texts) if texts else np.zeros((0, 384), dtype=np.float32)
        dim = int(embeddings.shape[1]) if embeddings.size else 384

        index = faiss.IndexFlatIP(dim)
        if len(texts) > 0:
            index.add(embeddings)

        serialized_chunks = [
            {
                "chunk_id": c.chunk_id,
                "source": c.source,
                "section": c.section,
                "text": c.text,
            }
            for c in chunks
        ]
        manifest = {
            "vector_db": "FAISS (IndexFlatIP)",
            "embedding_model": self.model_name,
            "model_name": self.model_name,
            "dimension": dim,
            "chunk_count": len(serialized_chunks),
            "source_hash": source_hash,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }

        faiss.write_index(index, str(self.index_file))
        self.chunks_file.write_text(json.dumps(serialized_chunks, indent=2), encoding="utf-8")
        self.manifest_file.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

        self.index = index
        self.chunks = serialized_chunks
        self.manifest = manifest
        return manifest

    def retrieve(self, query: str, top_k: int = 5) -> List[Dict[str, Any]]:
        """Embed user query and retrieve top-k most relevant website chunks from FAISS."""
        if self.index is None or not self.chunks:
            self.ensure_ready()

        if self.index is None or self.index.ntotal == 0:
            return []

        q_vec = self._embed_texts([query])
        k = min(top_k, self.index.ntotal)
        scores, indices = self.index.search(q_vec, k)

        results: List[Dict[str, Any]] = []
        for rank, idx in enumerate(indices[0]):
            if idx < 0 or idx >= len(self.chunks):
                continue
            chunk = self.chunks[idx]
            results.append(
                {
                    "chunk_id": chunk["chunk_id"],
                    "source": chunk["source"],
                    "section": chunk["section"],
                    "text": chunk["text"],
                    "score": round(float(scores[0][rank]), 4),
                }
            )
        return results
