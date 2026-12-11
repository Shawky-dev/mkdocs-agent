import os
import re
import subprocess
from pathlib import Path

from langchain_chroma import Chroma
from langchain_core.documents import Document
from langchain_ollama import OllamaEmbeddings

REPO = Path("data/mkdocs")
DOCS = REPO / "docs/user-guide"


def get_docs():
    if not REPO.exists():
        subprocess.run(["git", "clone", "--depth", "1", "https://github.com/mkdocs/mkdocs.git", str(REPO)], check=True)

    # the real cli.md is just a plugin tag, swap it for the --help output
    parts = ["# Command Line Interface"]
    for cmd in ["build", "get-deps", "gh-deploy", "new", "serve"]:
        help_text = subprocess.run(["mkdocs", cmd, "--help"], capture_output=True, text=True).stdout
        parts.append(f"### mkdocs {cmd}\n\n```\n{help_text}```")
    (DOCS / "cli.md").write_text("\n\n".join(parts))


def clean(text):
    out = []
    in_code = False
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("```"):
            in_code = not in_code
        if not in_code:
            if s.startswith(("<div", "</div", "<img", "<!--")):
                continue
            if re.match(r"^\[[^\]]+\]:\s", s):
                continue
            for _ in range(2):  # twice, for links inside links
                line = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", line)
            line = line.replace("**", "")
        out.append(line)
    return "\n".join(out)


def split_markdown(text):
    chunks = []
    current = []
    in_code = False
    for line in text.splitlines():
        if line.strip().startswith("```"):
            in_code = not in_code
        if line.startswith(("## ", "### ", "#### ")) and not in_code and current:
            chunks.append("\n".join(current))
            current = []
        current.append(line)
    if current:
        chunks.append("\n".join(current))
    return chunks


def add_breadcrumbs(pieces, filename):
    h2 = h3 = h4 = ""
    result = []
    for piece in pieces:
        first = piece.splitlines()[0] if piece else ""
        name = first.lstrip("#").strip()
        if first.startswith("## "):
            h2, h3, h4 = name, "", ""
        elif first.startswith("### "):
            h3, h4 = name, ""
        elif first.startswith("#### "):
            h4 = name
        crumb = " > ".join(x for x in [filename, h2, h3, h4] if x)
        result.append(crumb + "\n" + piece)
    return result


def load_chunks():
    chunks = []
    for path in sorted(DOCS.glob("*.md")):
        if path.name == "README.md":  # just a table of contents
            continue
        for piece in add_breadcrumbs(split_markdown(clean(path.read_text())), path.name):
            chunks.append(Document(page_content=piece, metadata={"source": path.name}))
    return chunks


def get_vectorstore():
    store = Chroma(
        collection_name="mkdocs",
        embedding_function=OllamaEmbeddings(model="nomic-embed-text", base_url=os.getenv("OLLAMA_HOST", "http://localhost:11434")),
        persist_directory="data/chroma_db",
        collection_metadata={"hnsw:space": "cosine"},
    )
    if store._collection.count() == 0:
        get_docs()
        store.add_documents(load_chunks())
    return store
