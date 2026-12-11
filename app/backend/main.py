from contextlib import asynccontextmanager

from fastapi import FastAPI
from langchain_core.messages import HumanMessage
from pydantic import BaseModel

from agent import build_agent


class Chat(BaseModel):
    question: str
    thread_id: str


@asynccontextmanager
async def lifespan(app):
    app.state.agent = build_agent()
    yield


app = FastAPI(lifespan=lifespan)


@app.post("/chat")
def chat(body: Chat):
    config = {"configurable": {"thread_id": body.thread_id}}
    messages = app.state.agent.invoke({"messages": [HumanMessage(body.question)]}, config)["messages"]
    start = max(i for i, m in enumerate(messages) if m.type == "human")  # only this turn
    tools = [{"name": c["name"], "args": c["args"]} for m in messages[start:] if m.type == "ai" for c in m.tool_calls]
    return {"answer": messages[-1].content, "tools": tools}
