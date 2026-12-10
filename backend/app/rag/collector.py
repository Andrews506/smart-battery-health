"""Collects and chunks website knowledge directly from repository files and documentation."""

from dataclasses import dataclass
import hashlib
from html.parser import HTMLParser
from pathlib import Path
import re
from typing import Dict, List, Tuple


@dataclass
class KnowledgeChunk:
    chunk_id: str
    source: str
    section: str
    text: str


class _HtmlTextExtractor(HTMLParser):
    """Extracts readable UI labels, headings, and descriptions from index.html."""

    def __init__(self) -> None:
        super().__init__()
        self._skip_depth = 0
        self._parts: List[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag in {"script", "style", "svg", "path", "defs"}:
            self._skip_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag in {"script", "style", "svg", "path", "defs"} and self._skip_depth > 0:
            self._skip_depth -= 1
        elif tag in {"h1", "h2", "h3", "p", "button", "label", "th", "option", "a", "li"}:
            self._parts.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0:
            cleaned = " ".join(data.split())
            if cleaned:
                self._parts.append(cleaned + " ")


def _get_repo_root() -> Path:
    # backend/app/rag/collector.py -> parents[3] is repo root (falls back to backend/ if containerized standalone)
    here = Path(__file__).resolve()
    repo_candidate = here.parents[3]
    if (repo_candidate / "index.html").exists():
        return repo_candidate
    return here.parents[2]


def _chunk_text(text: str, source: str, section: str, chunk_size: int = 550, overlap: int = 100) -> List[KnowledgeChunk]:
    normalized = re.sub(r"\n{3,}", "\n\n", text.strip())
    if not normalized:
        return []

    chunks: List[KnowledgeChunk] = []
    start = 0
    idx = 0
    length = len(normalized)
    while start < length:
        end = min(length, start + chunk_size)
        if end < length:
            split_at = normalized.rfind("\n", start + int(chunk_size * 0.55), end)
            if split_at == -1:
                split_at = normalized.rfind(" ", start + int(chunk_size * 0.6), end)
            if split_at > start:
                end = split_at
        piece = normalized[start:end].strip()
        if piece:
            chunk_id = f"{source}::{idx}"
            chunks.append(KnowledgeChunk(chunk_id=chunk_id, source=source, section=section, text=piece))
            idx += 1
        if end >= length:
            break
        start = max(start + 1, end - overlap)
    return chunks


def _split_markdown_sections(md_text: str) -> List[Tuple[str, str]]:
    sections: List[Tuple[str, str]] = []
    current_title = "Overview"
    buffer: List[str] = []
    for line in md_text.splitlines():
        if line.startswith("## ") or line.startswith("# "):
            if buffer:
                sections.append((current_title, "\n".join(buffer).strip()))
                buffer = []
            current_title = line.lstrip("# ").strip()
        else:
            buffer.append(line)
    if buffer:
        sections.append((current_title, "\n".join(buffer).strip()))
    return [(t, body) for t, body in sections if body]


def collect_website_documents(extra_docs_dir: Path | None = None) -> Tuple[List[KnowledgeChunk], str]:
    """Read website docs and codebase files, returning overlapping chunks and a SHA-256 fingerprint."""
    repo_root = _get_repo_root()
    backend_root = Path(__file__).resolve().parents[2]
    docs_dir = extra_docs_dir or Path(__file__).resolve().parent

    source_files: List[Tuple[str, Path, str]] = [
        ("website_docs.md", docs_dir / "website_docs.md", "markdown"),
        ("README.md", repo_root / "README.md", "markdown"),
        ("index.html", repo_root / "index.html", "html"),
        ("backend/app/models.py", backend_root / "app" / "models.py", "code"),
        ("backend/app/schemas.py", backend_root / "app" / "schemas.py", "code"),
        ("backend/app/routers/batteries.py", backend_root / "app" / "routers" / "batteries.py", "code"),
        ("backend/app/routers/chat.py", backend_root / "app" / "routers" / "chat.py", "code"),
        ("js/api.js", repo_root / "js" / "api.js", "code"),
        ("js/charts.js", repo_root / "js" / "charts.js", "code"),
    ]

    hasher = hashlib.sha256()
    all_chunks: List[KnowledgeChunk] = []

    for label, path, kind in source_files:
        if not path.exists():
            continue
        raw = path.read_text(encoding="utf-8", errors="ignore")
        hasher.update(label.encode("utf-8"))
        hasher.update(raw.encode("utf-8"))

        if kind == "markdown":
            for sec_idx, (sec_title, sec_body) in enumerate(_split_markdown_sections(raw)):
                prefixed = f"[{label} — {sec_title}]\n{sec_body}"
                all_chunks.extend(
                    _chunk_text(prefixed, source=f"{label}#{sec_idx}", section=sec_title)
                )
        elif kind == "html":
            extractor = _HtmlTextExtractor()
            extractor.feed(raw)
            extracted = re.sub(r"[ \t]+", " ", "".join(extractor._parts))
            extracted = f"[index.html UI Elements & Sections]\n{extracted}"
            all_chunks.extend(_chunk_text(extracted, source=label, section="Frontend UI"))
        else:
            # Summarize key signatures/docstrings + full bounded excerpt for code files
            summary_lines: List[str] = [f"[Code Reference: {label}]"]
            for line in raw.splitlines():
                stripped = line.strip()
                if stripped.startswith(("@router.", "class ", "def ", "function ", "// ", "\"\"\"", "app =")):
                    summary_lines.append(stripped)
            code_summary = "\n".join(summary_lines[:80])
            all_chunks.extend(_chunk_text(code_summary, source=label, section="Code & API Spec"))

    return all_chunks, hasher.hexdigest()
