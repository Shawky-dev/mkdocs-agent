from rag import add_breadcrumbs, clean, split_markdown

md = "# T\nintro\n## A\n```\n## not a heading\n```\n### B\nsee [docs](x.md) **now**\n## C"
chunks = add_breadcrumbs(split_markdown(clean(md)), "f.md")
assert len(chunks) == 4, chunks
assert chunks[1].startswith("f.md > A\n## A") and "## not a heading" in chunks[1]
assert chunks[2] == "f.md > A > B\n### B\nsee docs now"
assert chunks[3].startswith("f.md > C\n")
print("ok")
