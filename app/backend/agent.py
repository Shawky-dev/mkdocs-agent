import os
from datetime import datetime
from zoneinfo import ZoneInfo

from langchain_core.messages import SystemMessage
from langchain_core.tools import tool
from langchain_ollama import ChatOllama
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import START, MessagesState, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition

from rag import get_vectorstore

SYSTEM = (
    "You are an assistant for MkDocs users. You do NOT know MkDocs yourself: "
    "your memory of it is outdated and often wrong. The ONLY reliable source is "
    "the search_mkdocs_docs tool.\n"
    "Rule 1: for ANY question about MkDocs, your FIRST action must be a call to "
    "search_mkdocs_docs with a short query. Example: question 'how do I change "
    "the theme?' -> search_mkdocs_docs(query='theme setting'). Answer only from "
    "the returned text and name the source file it shows. Never write URLs. "
    "If the answer is not in the results, say you don't know.\n"
    "Rule 2: use get_time when the answer needs today's date, the year or the time.\n"
    "Rule 3: for greetings or general chat, answer directly without tools.\n"
    "Rule 4: if a question needs BOTH MkDocs info AND the date/year, call BOTH "
    "tools before answering. Example: 'write a site_description that mentions "
    "today's date' -> call search_mkdocs_docs(query='site_description setting') "
    "AND get_time."
)


def build_agent():
    vectorstore = get_vectorstore()

    @tool
    def search_mkdocs_docs(query: str) -> str:
        """Search the MkDocs user guide (docs for the MkDocs static site generator).
        Use this for ANY question about using MkDocs: installation, writing pages and
        navigation, mkdocs.yml settings, themes, plugins, CLI commands (build, serve,
        gh-deploy, new, get-deps) and deploying. Pass a short query with just the key
        terms (e.g. 'copyright setting'), not the user's whole question."""
        results = vectorstore.similarity_search(query, k=3)
        return "\n\n---\n\n".join(f"Source: {d.metadata['source']}\n{d.page_content}" for d in results)

    @tool
    def get_time(timezone: str = "UTC") -> str:
        """Get the current date and time. Use it whenever the answer depends on
        today's date, the current year, or the time. `timezone` is an IANA name
        like 'Africa/Cairo' or 'Europe/London'."""
        return datetime.now(ZoneInfo(timezone)).strftime("%A %d %B %Y, %H:%M")

    tools = [search_mkdocs_docs, get_time]
    llm = ChatOllama(
        model=os.getenv("MODEL", "gpt-oss:120b"),
        base_url="https://ollama.com",
        client_kwargs={"headers": {"Authorization": f"Bearer {os.environ['OLLAMA_API_KEY']}"}},
        temperature=0,
    ).bind_tools(tools)

    def agent(state: MessagesState):
        return {"messages": [llm.invoke([SystemMessage(SYSTEM)] + state["messages"])]}

    builder = StateGraph(MessagesState)
    builder.add_node("agent", agent)
    builder.add_node("tools", ToolNode(tools, handle_tool_errors=True))
    builder.add_edge(START, "agent")
    builder.add_conditional_edges("agent", tools_condition)
    builder.add_edge("tools", "agent")
    return builder.compile(checkpointer=InMemorySaver())
