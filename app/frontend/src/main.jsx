import { useState } from "react";
import { createRoot } from "react-dom/client";

const threadId = crypto.randomUUID();

function App() {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);

  async function send(e) {
    e.preventDefault();
    if (!question.trim()) return;
    setMessages((m) => [...m, { role: "you", text: question }]);
    setQuestion("");
    setLoading(true);
    try {
      const res = await fetch("/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, thread_id: threadId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `server said ${res.status}`);
      setMessages((m) => [...m, { role: "agent", text: data.answer, tools: data.tools }]);
    } catch (err) {
      setMessages((m) => [...m, { role: "agent", text: `Error: ${err.message}`, tools: [] }]);
    }
    setLoading(false);
  }

  return (
    <main style={{ maxWidth: 720, margin: "2rem auto", fontFamily: "sans-serif" }}>
      <h1>MkDocs agent</h1>
      {messages.map((m, i) => (
        <div key={i} style={{ margin: "1rem 0" }}>
          <b>{m.role}:</b>
          <div style={{ whiteSpace: "pre-wrap" }}>{m.text}</div>
          {m.tools && (
            <small style={{ color: "#666" }}>
              tools: {m.tools.length ? m.tools.map((t) => `${t.name}(${JSON.stringify(t.args)})`).join(", ") : "none"}
            </small>
          )}
        </div>
      ))}
      {loading && <p>thinking...</p>}
      <form onSubmit={send} style={{ display: "flex", gap: 8 }}>
        <input
          aria-label="question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          style={{ flex: 1 }}
          placeholder="Ask about MkDocs"
        />
        <button disabled={loading}>Send</button>
      </form>
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
