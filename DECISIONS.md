# decisions log

#### 1. Vector DB + distance metric
- **Vector DB:** Chroma ,simplest option, saves to disk with little setup
- **Distance metric:** Cosine Similarity
- **Why this metric fits my embeddings:** since most text embedding uses cosine, the nomic uses normalized vectors so using smt like "euclidean" would yield the same results but for consistency sake using cosine is a better convention

#### 2. Embedding model
- **Model:** nomic-embed-text, same as the lab
- **Options i looked at:** nomic-embed-text (768 dims, 274MB, long input ~2048 by default up to 8192 tokens), mxbai-embed-large (1024 dims, max 512 tokens), all-minilm (384 dims, tiny, max 256 tokens)
- **Why:** my longest chunks (plugins, Configuration Inheritance) are ~1300 tokens. mxbai and all-minilm would silently cut the end off those before embedding, nomic fits them. also small and runs locally through ollama

#### 3. Where i run it
- **Platform:** google colab with T4 gpu, free and the models run faster
- **Problem:** ollama isnt on colab so i install it in the notebook and run ollama serve in the background
- **Problem:** pip warning about google-adk and tweepy, just a warning, i dont use them so ignored it

#### 4. Docs structure
- **Files:** 9 md files in docs/user-guide
- **configuration.md:** ~9 `##` sections and ~35 `###`, each `###` is one setting (site_name, copyright, theme...)
- **Problem:** `grep "^#{1,4} "` printed nothing cuz colab reads `{}` as python, used `^#+ ` instead

#### 5. cli.md
- **Problem:** cli.md is only 159 chars, it's just a `::: mkdocs-click` plugin tag that makes the cli tables when the site gets built, no real info in the file
- **Decision:** replace it with the real `mkdocs --help` output for each command
- **Why:** skipping it means the agent knows nothing about commands like `mkdocs serve`, keeping it adds a useless chunk
- **How:** pip installed mkdocs, ran `mkdocs <cmd> --help` for the 5 commands (build, get-deps, gh-deploy, new, serve) with subprocess, wrote each one under its own `### mkdocs <cmd>` heading so every command becomes its own chunk

#### 6. Chunking
- **Method:** split at `##` and `###` headings
- **Why:** splitting at `##` like the lab puts 11 settings in one chunk so the vector ends up in the middle of all of them, `###` gives each setting its own chunk. also cut at `##` cuz otherwise a `##` heading and its intro get glued to the end of the previous `###` chunk (like "Documentation layout" ending up inside remote_name)
- **Code blocks:** `# Query string example` lines are yaml comments inside code blocks not headings, so the splitter ignores lines inside ``` blocks, otherwise a setting's explanation and its example end up in different chunks. keeping the code, it's what people copy into mkdocs.yml
- **Result:** configuration.md → 42 chunks, site_name chunk has its explanation + yaml example together
- **Longest chunk check:** plugins was the biggest, 5335 chars (~1300 tokens), it had the general plugin stuff + every search plugin option in one chunk
- **Update:** also split at `####`, now the search options are in their own "Search" chunk. didnt go deeper cuz chunks like `###### Options` make no sense alone. configuration.md → 46 chunks
- **Longest after that:** "Configuration Inheritance", 5232 chars (~1300 tokens). kept it as one chunk, it has no subheadings and it's all one topic. size is fine too, 3 chunks like that still fit in the llm's 8192 ctx and it's under the embedding model's limit
- **All files:** 9 files → 95 chunks. cli.md gave 6 = title + the 5 commands, so the generated cli page split like i wanted

#### 7. README.md
- **Problem:** it's just the table of contents of the user guide, a list of links to the other pages, no real instructions
- **Decision:** skip it → 94 chunks
- **Why:** it has phrases like "Deploying Your Docs" so it could show up in the top 3 for a deploy question and take a slot without giving any actual info

#### 8. Breadcrumbs
- **Decision:** every chunk gets its heading path on top like `configuration.md > Formatting options > plugins > Search`
- **Why:** after splitting a chunk forgets where it was in the page, and headings like "Search" or "Options" mean nothing alone. the lab did a smaller version of this ([page title] on top)
- **Reset:** a new `##` clears the remembered `###`/`####`, otherwise "Documentation layout" would get `> remote_name` stuck on it

#### 9. Cleaning
- **Checked first:** counted markup in the 94 chunks, `!!!` 0, `<` 10, `](` 27, `**` 37
- **Admonitions:** none in these docs so nothing to clean there
- **HTML (`<`):** it's a mix so i cant just delete everything in `<>`. strip the image carousel html in choosing-your-theme (`<div>`, `<img>`, just slideshow layout) and the empty `<!-- -->` comments. keep `<IP:PORT>` (tells you what to type), `<script>` stuff in code examples, `<h2>` when the docs are talking about it, and `<https://...>` links
- **Links (`](`):** strip the url and keep the text, `[Plugins](../dev-guide/plugins.md)` → `Plugins`. the urls are mostly relative paths to files that arent even in my db, the agent cant open links anyway, and the meaning is already in the link text. also drop the `[name]: url` lines at the bottom of pages, they're just urls
- **Bold (`**`):** strip the `**` markers and keep the words, they're wasted context tokens and add nothing to the meaning
- **Result:** `<` 10 → 8 chunks, `](` 27 → 4, `**` 37 → 1. the ones left are inside code blocks (like link examples in writing-your-docs), kept them on purpose
- **Rule:** only clean stuff i actually saw is noise, never inside code blocks

#### 10. Chroma + first retrieval test
- **Setup:** nomic-embed-text + chroma, collection metadata `hnsw:space: cosine`, saved to `chroma_db`. delete the folder before building cuz running the cell twice adds all the chunks again and you get duplicates
- **Test:** "How do I set the copyright?" (k=3, cosine distance, lower = closer)
  - 0.326 | configuration.md > Project information > copyright
  - 0.481 | customizing-your-theme.md
  - 0.485 | configuration.md > Project information > edit_uri
- **Good?** yes, the right chunk is #1 with a big gap to #2
- **Side effect (copyright test):** edit_uri came #3 cuz it has the same breadcrumb start (`configuration.md > Project information`) as copyright, so sibling settings end up close on the map. fine for now, copyright still wins by a lot and siblings are usually related anyway

#### 11. Testing the 4 sample questions (deliverable 5)
- **docs** "How do I add a page to the navigation?"
  - 0.308 | writing-your-docs.md > File layout > Configure Pages and Navigation
  - 0.362 | configuration.md > Documentation layout > nav
  - 0.43 | configuration.md > Documentation layout > not_in_nav
  - good, top 2 are exactly right
- **time** "What's today's date?"
  - 0.554 | configuration.md > Live Reloading > dev_addr
  - 0.558 | installation.md
  - 0.562 | localizing-your-theme.md > Supported locales
  - all junk, the vector db always returns k results even when nothing matches
- **both** "Give me the copyright line for my mkdocs.yml with the current year."
  - 0.366 | cli.md > mkdocs get-deps
  - 0.373 | installation.md
  - 0.375 | configuration.md > Project information > copyright
  - copyright only #3, the extra words ("mkdocs.yml", "current year") pull it toward install stuff
- **none** "Hi, what can you help me with?"
  - 0.459 | localizing-your-theme.md > Contributing theme translations
  - 0.464 | configuration.md > Formatting options > plugins > Search
  - 0.484 | choosing-your-theme.md > mkdocs
  - all junk, same as the date one
- **Cutoff idea:** thought about cutting results with a bad distance, but useful and useless results overlap (get-deps 0.366 and installation 0.373 beat copyright 0.375) so there's no single number that works
- **Real fix = the agent:** it decides if it should search at all (date → only time tool, hi → no tool) and writes its own short search query. tested by hand: "copyright line" → 0.416 copyright is #1, next is 0.487. the distance is higher than before but the ranking + gap is what matters

#### 12. Search tool description
- **Tool:** `search_mkdocs_docs(query)`, returns the top 3 chunks with their source file
- **Description says:** what it searches (mkdocs user guide), when to use it (ANY mkdocs question + topic list from the file names and the 5 cli commands), and to pass a short query with the key terms not the whole question
- **Why the short query part:** from the test above, the long copyright question put copyright #3, "copyright line" put it #1. the llm only knows how to use the tool from its name + description so i put that in there

#### 13. Time tool
- **Tool:** `get_time(timezone)`, returns the date + time in an IANA timezone like `Africa/Cairo`
- **Default timezone:** UTC instead of the lab's "local". colab runs in a google data center on UTC, so "local" would give a cairo user 20:01 when it's 22:01 for them. UTC is at least clearly labeled, and the llm can pass the user's timezone when it knows it

#### 14. The agent (deliverable 6)
- **Model:** qwen3:4b-instruct, temperature 0 so it answers the same way every run (easier to test), num_ctx 8192
- **Graph:** the react loop from the lab (section 9): start → agent → tools → back to agent, or agent → end. saved as graph.png
- **Dashed vs solid:** the dashed arrows are the llm deciding (tools or end), the solid tools → agent arrow always goes back so the llm sees the tool result and can call another tool. that back arrow is what makes it an agent and not one-shot rag
- **Left out:** the lab's long-term memory + summarization, the assignment doesnt ask for them
- **System prompt:** mkdocs assistant, search tool for mkdocs questions, time tool for date/time, answer short + mention the source file

![graph](graph.png)

#### 15. First trace: the agent skipped the tool
- **What happened:** "How do I add a page to the navigation?" → no tool call at all, it answered from its own training memory (mkdocs is popular so qwen kinda knows it)
- **Why it's bad:** it said pages go in `site/docs` (wrong, it's `docs/`, `site/` is the built site), made up a link, and wrote "Source: mkdocs.yml configuration section" even tho it never read anything = fake citation
- **Fix:** strict system prompt. MUST call search_mkdocs_docs for any mkdocs question even if it thinks it knows, answer ONLY from the results, cite the source file from the results, say "i dont know" if it's not there, no tools for greetings
- **Didnt work:** still no tool call, answered from memory again with another made up "Source" url. the 4b model ignores orders when it thinks it knows (the lab warned about this)
- **Options:** stronger prompt (free), bigger model qwen3:14b (fits on the T4 but slower), or always search in code (reliable but then the agent isnt deciding anymore). tried the cheapest first
- **Prompt v3:** told it WHY ("your memory of mkdocs is outdated and often wrong"), gave an example tool call, numbered rules, "never write urls"
- **Worked:** called search_mkdocs_docs with `query: add page to navigation` (short query like the description says), got the right 3 chunks, answer says paths are relative to `docs_dir` (default `docs`) and cites the real files (writing-your-docs.md, configuration.md)
- **Still not perfect:** answer is long (dumped all 3 chunks) and says titles come from page names even tho its own example sets them. small model paraphrasing

#### 16. Agent traces (deliverable 7)
- **docs** "How do I add a page to the navigation?" → search_mkdocs_docs(query="add page to navigation") → right answer from writing-your-docs.md + configuration.md. ✅ right tool
- **time** "What's today's date?" → get_time(timezone="UTC") → "Friday, 11 December 2026". ✅ right tool, no search so no junk chunks
- **both** (prompt v3) "Give me the copyright line for my mkdocs.yml with the current year." → only get_time, skipped the search, copyright example from memory + fake "Source" line. ❌ small models are bad at chaining 2 tools
- **Fix:** prompt v4, added Rule 4: if it needs mkdocs info AND the date call BOTH tools, with an example that's NOT my test question (otherwise it could just copy the example and the test proves nothing)
- **both** (prompt v4) → search_mkdocs_docs(query="copyright setting") + get_time in the same step → copyright chunk #1 → `copyright: © 2026 Your Organization Name`, source configuration.md. ✅ both tools. the docs only say what the setting is, the exact line is the model putting that together with the year
- **none** "Hi, what can you help me with?" → no tool, just a greeting. ✅
- **docs** (prompt v4, re-run) → search_mkdocs_docs(query="add page to navigation") still works, rule 4 didnt break it. small mistake: says not_in_nav is "available in 1.6+" but the chunk says new in 1.5, changed in 1.6
- **Final:** 4/4 right tool choices with prompt v4
- **Re-ran everything after each prompt change** cuz a new rule could break the questions that already worked
