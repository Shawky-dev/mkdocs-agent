import { useState } from "react"
import { createRoot } from "react-dom/client"
import { ArrowUpIcon, BookOpenIcon, ChevronDownIcon, ClockIcon, SquarePenIcon, WrenchIcon } from "lucide-react"

import "./index.css"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Markdown } from "@/components/ui/markdown"
import { Message, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { PromptInput, PromptInputAction, PromptInputActions, PromptInputTextarea } from "@/components/ui/prompt-input"

type Tool = { name: string; args: Record<string, unknown> }
type Msg = { id: string; role: "user" | "agent"; text: string; tools?: Tool[]; error?: boolean }

const SUGGESTIONS = [
  "How do I add a page to the navigation?",
  "What's today's date?",
  "Give me the copyright line for my mkdocs.yml with the current year.",
  "Hi, what can you help me with?",
]

const TOOL_ICONS: Record<string, typeof WrenchIcon> = { search_mkdocs_docs: BookOpenIcon, get_time: ClockIcon }

// follow the OS light/dark setting
const dark = window.matchMedia("(prefers-color-scheme: dark)")
const applyTheme = () => document.documentElement.classList.toggle("dark", dark.matches)
applyTheme()
dark.addEventListener("change", applyTheme)

function ToolCalls({ tools }: { tools: Tool[] }) {
  return (
    <Collapsible className="w-fit max-w-full">
      <CollapsibleTrigger className="group flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted">
        <WrenchIcon className="size-3" />
        Used {tools.map((t) => t.name).join(", ")}
        <ChevronDownIcon className="size-3 transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 space-y-1.5">
        {tools.map((t, i) => {
          const Icon = TOOL_ICONS[t.name] ?? WrenchIcon
          return (
            <div key={i} className="flex items-start gap-2 rounded-lg bg-muted/60 px-3 py-2 font-mono text-xs">
              <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span className="break-all">
                <span className="font-semibold">{t.name}</span>
                <span className="text-muted-foreground">({JSON.stringify(t.args)})</span>
              </span>
            </div>
          )
        })}
      </CollapsibleContent>
    </Collapsible>
  )
}

function App() {
  const [threadId, setThreadId] = useState(() => crypto.randomUUID())
  const [messages, setMessages] = useState<Msg[]>([])
  const [input, setInput] = useState("")
  const [loading, setLoading] = useState(false)

  async function send(question = input) {
    question = question.trim()
    if (!question || loading) return
    setMessages((m) => [...m, { id: crypto.randomUUID(), role: "user", text: question }])
    setInput("")
    setLoading(true)
    let reply: Msg
    try {
      const res = await fetch("/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, thread_id: threadId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.detail || `server said ${res.status}`)
      reply = { id: crypto.randomUUID(), role: "agent", text: data.answer, tools: data.tools }
    } catch (err) {
      reply = { id: crypto.randomUUID(), role: "agent", text: (err as Error).message, error: true }
    }
    setMessages((m) => [...m, reply])
    setLoading(false)
  }

  function newChat() {
    setThreadId(crypto.randomUUID())
    setMessages([])
  }

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <BookOpenIcon className="size-4" />
          </div>
          <div className="leading-tight">
            <h1 className="text-sm font-semibold">MkDocs guide</h1>
            <p className="text-xs text-muted-foreground">answers from the MkDocs user guide</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={newChat} disabled={!messages.length}>
          <SquarePenIcon /> New chat
        </Button>
      </header>

      {messages.length === 0 ? (
        <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4">
          <div className="text-center">
            <h2 className="text-2xl font-semibold tracking-tight">What do you want to know about MkDocs?</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              It searches the docs and checks the date when it needs to.
            </p>
          </div>
          <div className="grid w-full max-w-2xl gap-2 sm:grid-cols-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => send(s)}
                className="rounded-xl border px-4 py-3 text-left text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {s}
              </button>
            ))}
          </div>
        </main>
      ) : (
        <MessageScrollerProvider autoScroll>
          <MessageScroller className="flex-1">
            <MessageScrollerViewport className="outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset">
              <MessageScrollerContent className="mx-auto w-full max-w-3xl px-4 py-8">
                {messages.map((m) => (
                  <MessageScrollerItem key={m.id} messageId={m.id} scrollAnchor={m.role === "user"}>
                    {m.role === "user" ? (
                      <Message align="end">
                        <MessageContent>
                          <Bubble variant="secondary" align="end">
                            <BubbleContent className="whitespace-pre-wrap">{m.text}</BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                    ) : (
                      <Message>
                        <MessageContent>
                          {m.tools && m.tools.length > 0 && <ToolCalls tools={m.tools} />}
                          {m.error ? (
                            <Bubble variant="destructive">
                              <BubbleContent>{m.text}</BubbleContent>
                            </Bubble>
                          ) : (
                            <Markdown id={m.id} className="prose prose-sm max-w-none dark:prose-invert">
                              {m.text}
                            </Markdown>
                          )}
                        </MessageContent>
                      </Message>
                    )}
                  </MessageScrollerItem>
                ))}
                {loading && <span className="shimmer text-sm">Thinking…</span>}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>
      )}

      <div className="mx-auto w-full max-w-3xl px-4 pb-4">
        <PromptInput value={input} onValueChange={setInput} onSubmit={() => send()} isLoading={loading}>
          <PromptInputTextarea placeholder="Ask about MkDocs…" aria-label="Question" className="px-3 dark:bg-transparent" />
          <PromptInputActions className="justify-end">
            <PromptInputAction tooltip="Send">
              <Button size="icon" className="rounded-full" disabled={loading || !input.trim()} onClick={() => send()} aria-label="Send">
                <ArrowUpIcon />
              </Button>
            </PromptInputAction>
          </PromptInputActions>
        </PromptInput>
        <p className="mt-2 text-center text-xs text-muted-foreground">It can still get things wrong. Check the source file it names.</p>
      </div>
    </div>
  )
}

createRoot(document.getElementById("root")!).render(<App />)
