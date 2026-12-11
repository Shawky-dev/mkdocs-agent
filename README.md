# MkDocs guide agent

a langgraph agent that helps people use [MkDocs](https://github.com/mkdocs/mkdocs). it has 2 tools:
- `search_mkdocs_docs(query)`: rag over the mkdocs user guide (`docs/user-guide/*.md`)
- `get_time(timezone)`: the current date and time

everything runs locally with ollama on google colab (T4 gpu).

## how to run
1. open the notebook in colab, runtime → T4 GPU
2. run the cells in order: install ollama + start `ollama serve` in the background, pull `qwen3:4b-instruct` and `nomic-embed-text`, pip install `langgraph langchain-ollama langchain-chroma mkdocs`, clone the mkdocs repo
3. the rest builds the cli page, chunks + cleans the docs, puts them in chroma and builds the agent

---

## 1. chunking method
- **method:** split at `##`, `###` and `####` headings, ignoring anything inside ``` code blocks
- **why `###`:** in configuration.md each `###` is one setting (site_name, copyright, theme...). splitting at `##` like the lab puts 11 settings in one chunk (like "Project information"), so its vector ends up in the middle of all of them and isnt close to a question about just one
- **why `##` too:** otherwise a `##` heading and its intro get glued to the end of the previous `###` chunk (like "Documentation layout" ending up inside remote_name)
- **why `####`:** the longest chunk was plugins (5335 chars, ~1300 tokens) and it had the general plugin stuff + every search plugin option in one chunk. splitting at `####` gives the search options their own chunk. didnt go deeper cuz chunks like `###### Options` make no sense alone
- **code blocks:** lines like `# Query string example` are yaml comments inside code blocks, not headings. the splitter ignores lines inside ``` blocks so a setting's explanation and its example stay in the same chunk
- **breadcrumbs:** every chunk gets its heading path on top, like `configuration.md > Formatting options > plugins > Search`. after splitting a chunk forgets where it was in the page, and headings like "Search" mean nothing alone. a new `##` clears the remembered `###`/`####`
- **cli.md:** the file is just a `::: mkdocs-click` plugin tag (159 chars, no real info, the tables only exist after the site is built). replaced it with the real `mkdocs <cmd> --help` output for the 5 commands (build, get-deps, gh-deploy, new, serve), each under its own `### mkdocs <cmd>` heading so every command is its own chunk
- **README.md (in user-guide):** skipped it, it's just a table of contents with links. it has phrases like "Deploying Your Docs" so it could take a top 3 slot without giving any real info
- **how i checked it:**
  - configuration.md → 46 chunks, the site_name chunk has its explanation + yaml example together
  - longest chunk after the `####` split: "Configuration Inheritance", 5232 chars (~1300 tokens), kept it as one chunk cuz it has no subheadings and it's one topic
  - all files → 94 chunks. cli.md gave 6 = title + the 5 commands

## 2. chunk cleaning
checked what's actually in the chunks before cleaning anything:

| markup | chunks before | what i did | chunks after |
|---|---|---|---|
| `!!!` admonitions | 0 | nothing to clean | 0 |
| `<` html | 10 | stripped the image carousel html in choosing-your-theme (`<div>`, `<img>`) and empty `<!-- -->` comments | 8 |
| `](` links | 27 | `[Plugins](../dev-guide/plugins.md)` → `Plugins`, dropped `[name]: url` lines | 4 |
| `**` bold | 37 | removed the `**` markers, kept the words | 1 |

- **what i kept on purpose:** everything inside code blocks (it's what people copy into mkdocs.yml, the leftover `](` and `**` are in there), `<IP:PORT>` (tells you what to type), `<script>` in code examples, `<h2>` when the docs are talking about it, `<https://...>` links
- **why strip links:** the urls are mostly relative paths to files that arent even in my db, the agent cant open links anyway, and the meaning is already in the link text
- **why strip bold:** wasted context tokens, adds nothing to the meaning
- **rule:** only clean stuff i actually saw is noise, never inside code blocks

## 3. embedding model
- **model:** `nomic-embed-text` (768 dims, 274MB, runs locally through ollama)
- **options i looked at:** mxbai-embed-large (1024 dims, max 512 tokens), all-minilm (384 dims, tiny, max 256 tokens)
- **why:** my longest chunks are ~1300 tokens. mxbai and all-minilm would silently cut the end off those before embedding, nomic fits them

## 4. vector db + distance metric
- **vector db:** Chroma, simplest option that saves to disk with little setup. the lab's InMemoryVectorStore forgets everything on restart and re-embeds every run, faiss needs saving by hand, pgvector needs a postgres server
- **distance metric:** cosine (chroma's default is l2, set `hnsw:space: cosine`, chroma reports it as a distance so 0 = same meaning)
- **why:** most text embedding models use cosine. nomic gives normalized vectors so euclidean would rank the same, but cosine is the convention and stays correct if i ever switch to a model that doesnt normalize
- **note:** i delete the `chroma_db` folder before building, otherwise running the cell twice adds all the chunks again and you get duplicates

## 5. sample questions + retrieved context
top 3 for each question (cosine distance, lower = closer, first line of each chunk = its breadcrumb):

**docs: "How do I add a page to the navigation?"** ✅ top 2 are exactly right
- 0.308 | writing-your-docs.md > File layout > Configure Pages and Navigation
- 0.362 | configuration.md > Documentation layout > nav
- 0.43 | configuration.md > Documentation layout > not_in_nav

**time: "What's today's date?"** ❌ all junk, the vector db always returns k results even when nothing matches
- 0.554 | configuration.md > Live Reloading > dev_addr
- 0.558 | installation.md
- 0.562 | localizing-your-theme.md > Supported locales

**both: "Give me the copyright line for my mkdocs.yml with the current year."** ⚠️ copyright only #3, the extra words ("mkdocs.yml", "current year") pull it toward install stuff
- 0.366 | cli.md > mkdocs get-deps
- 0.373 | installation.md
- 0.375 | configuration.md > Project information > copyright

**none: "Hi, what can you help me with?"** ❌ all junk
- 0.459 | localizing-your-theme.md > Contributing theme translations
- 0.464 | configuration.md > Formatting options > plugins > Search
- 0.484 | choosing-your-theme.md > mkdocs

**what i learned from this:**
- thought about a distance cutoff but useful and useless results overlap (get-deps 0.366 and installation 0.373 beat copyright 0.375) so there's no single number that works
- the real fix is the agent: it decides if it should search at all and writes its own short query. tested by hand: "copyright line" → copyright #1 at 0.416, next is 0.487
- side effect of breadcrumbs: sibling settings share the start of their breadcrumb (`configuration.md > Project information`) so they end up close, like edit_uri showing up for copyright questions. fine cuz the right one still wins by a lot

## 6. the agent
- **model:** qwen3:4b-instruct, temperature 0 (same answer every run, easier to test), num_ctx 8192
- **graph:** the react loop from the lab: start → agent → tools → back to agent, or agent → end. the dashed arrows are the llm deciding, the solid tools → agent arrow always goes back so it can see the tool result and call another tool. that back arrow is what makes it an agent and not one-shot rag
- **left out:** the lab's long-term memory + summarization, not needed here

![graph](graph.png)

**search tool description:** what it searches, when to use it (any mkdocs question + topics from the file names and the cli commands), and "pass a short query with just the key terms, not the user's whole question" (cuz of the copyright test above)

**time tool:** default timezone is UTC instead of the lab's "local". colab runs in a google data center on UTC, so "local" would give a cairo user 20:01 when it's 22:01 for them

**system prompt (v4):**
```
You are an assistant for MkDocs users. You do NOT know MkDocs yourself: your memory of it
is outdated and often wrong. The ONLY reliable source is the search_mkdocs_docs tool.
Rule 1: for ANY question about MkDocs, your FIRST action must be a call to search_mkdocs_docs
with a short query. Example: question 'how do I change the theme?' ->
search_mkdocs_docs(query='theme setting'). Answer only from the returned text and name the
source file it shows. Never write URLs. If the answer is not in the results, say you don't know.
Rule 2: use get_time when the answer needs today's date, the year or the time.
Rule 3: for greetings or general chat, answer directly without tools.
Rule 4: if a question needs BOTH MkDocs info AND the date/year, call BOTH tools before
answering. Example: 'write a site_description that mentions today's date' ->
call search_mkdocs_docs(query='site_description setting') AND get_time.
```

**how i got there:**
- v1 (short prompt): the docs question got no tool call, it answered from memory, said pages go in `site/docs` (wrong, it's `docs/`) and wrote a fake "Source" line
- v2 (strict "you MUST call..."): still no tool call, the 4b model ignores orders when it thinks it knows
- options were a stronger prompt, qwen3:14b, or always searching in code (but then the agent isnt deciding). tried the cheapest first
- v3 (tell it WHY its memory is unreliable + an example + numbered rules + "never write urls"): docs question worked
- v4: the both question only called get_time and skipped the search, so added rule 4. the example is on purpose NOT my test question, otherwise it could just copy it and the test proves nothing
- re-ran all 4 questions after every prompt change cuz a new rule could break the ones that worked

## 7. agent traces (prompt v4)

| question | type | tools called (args) | final answer | right? |
|---|---|---|---|---|
| How do I add a page to the navigation? | docs | `search_mkdocs_docs(query="add page to navigation")` | add pages under `nav` in mkdocs.yml, paths relative to `docs_dir` (default `docs`), titles, sub-sections, external links. source: writing-your-docs.md, configuration.md | ✅ |
| What's today's date? | time | `get_time(timezone="UTC")` | "Today's date is Friday, 11 December 2026." | ✅ |
| Give me the copyright line for my mkdocs.yml with the current year. | both | `search_mkdocs_docs(query="copyright setting")` + `get_time(timezone="UTC")` in the same step | `copyright: © 2026 Your Organization Name`, source: configuration.md | ✅ |
| Hi, what can you help me with? | none | none | greeting + what it can help with | ✅ |

4/4 right tool choices. full `trace=True` output is in the notebook.

**still not perfect:**
- answers are long, it dumps most of the 3 chunks
- small paraphrasing mistakes: says nav titles come from page names even tho its own example sets them, says not_in_nav is "available in 1.6+" but the docs say new in 1.5, changed in 1.6
- the copyright line format is the model putting the setting together with the year, the docs only say what the setting is (`default: null`)

## Bonus: running app
a small web app around the same agent. fastapi backend in `app/backend/`, react chat in `app/frontend/` (shadcn/ui chat components + prompt-kit markdown and input, follows your light/dark setting), and an ollama container that only does the embeddings (`nomic-embed-text`, cpu is fine, same as the notebook)

**model:** the app uses `deepseek-v4.1-flash` through OpenCode Go (openai compatible api, `https://opencode.ai/zen/go/v1`). i started with ollama cloud but the free tier had no credits left, every cloud model gave a 402. all the traces in deliverable 7 are from the notebook with local `qwen3:4b-instruct`, so the app's answers wont match them word for word

you can switch the llm in `.env`:
| `LLM_PROVIDER` | what it uses | key |
|---|---|---|
| `opencode` (default) | OpenCode Go, `LLM_MODEL=deepseek-v4.1-flash` | `OPENCODE_API_KEY` |
| `ollama-cloud` | ollama.com, e.g. `gpt-oss:120b` | `OLLAMA_API_KEY` |
| `ollama` | the local ollama container, e.g. `qwen3:4b-instruct` (pull it first: `docker compose exec ollama ollama pull qwen3:4b-instruct`) | none |

`LLM_BASE_URL` and `LLM_MODEL` are optional, each provider has a default

**run it:**
1. `cp .env.example .env` and fill in your key
2. `docker compose up --build`
3. open http://localhost:3000

first start takes a few min: ollama pulls the embedding model, then the backend clones the mkdocs repo, builds cli.md and fills chroma (94 chunks, same as the notebook). after that the db is kept in a docker volume so it skips this

the key stays in the backend container, the frontend only talks to `/chat`:
```
POST /chat  {"question": "...", "thread_id": "..."}
→ {"answer": "...", "tools": [{"name": "search_mkdocs_docs", "args": {"query": "..."}}]}
```
if the llm call fails the ui shows why (like `invalid API key` or `out of credits`) instead of a plain 500

**same 4 questions through the app (deepseek-v4.1-flash):**
| question | tools called (args) | right? |
|---|---|---|
| How do I add a page to the navigation? | `search_mkdocs_docs(query="nav configuration pages navigation")` | ✅ |
| What's today's date? | `get_time(timezone="UTC")` | ✅ |
| Give me the copyright line for my mkdocs.yml with the current year. | `search_mkdocs_docs(query="copyright setting")` + `get_time(timezone="UTC")` | ✅ |
| Hi, what can you help me with? | none | ✅ |
