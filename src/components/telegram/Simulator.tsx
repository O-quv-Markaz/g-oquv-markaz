"use client";

import { Loader2, RefreshCw, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState, useTransition } from "react";
import { simulateAction, simulatorMessagesAction } from "@/app/actions/telegram";
import { PageHeader } from "@/components/admin/common";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";

interface Msg { id: string; text: string; status: string; key: string; at: string }
/** Development only: act as a fake Telegram user. Uses the same bot code as the webhook; messages the bot sends appear in the chat. */
export function Simulator() {
  const t = useTranslations("tg.sim"); const [pending, start] = useTransition();
  const [chat, setChat] = useState("900001"), [from, setFrom] = useState(""), [token, setToken] = useState(""), [phone, setPhone] = useState(""), [cuid, setCuid] = useState(""), [text, setText] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const chatNum = Number(chat) || 0;
  const refresh = useCallback(async () => { if (chatNum > 0) setMsgs((await simulatorMessagesAction(chatNum)) ?? []); }, [chatNum]);
  useEffect(() => { void refresh(); const i = setInterval(() => void refresh(), 3000); return () => clearInterval(i); }, [refresh]);
  const fromNum = from ? Number(from) : undefined;
  const run = (body: Record<string, unknown>) => start(async () => { await simulateAction({ chatId: chatNum, fromId: fromNum, ...body }); await refresh(); });
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} back={<Link href="/admin/settings" className="text-sm font-semibold text-primary">← {t("back")}</Link>} />
      <div className="grid gap-5 lg:grid-cols-[360px_1fr]">
        <section className="card space-y-4 p-5" data-testid="sim-controls">
          <Field label={t("chatId")} htmlFor="s-chat" hint={t("chatHint")}><TextInput id="s-chat" inputMode="numeric" value={chat} onChange={(e) => setChat(e.target.value.replace(/\D/g, ""))} data-testid="s-chat" /></Field>
          <Field label={t("fromId")} htmlFor="s-from" hint={t("fromHint")} optional><TextInput id="s-from" inputMode="numeric" value={from} onChange={(e) => setFrom(e.target.value.replace(/\D/g, ""))} data-testid="s-from" /></Field>
          <div className="space-y-2"><Field label={t("token")} htmlFor="s-token"><TextInput id="s-token" value={token} onChange={(e) => setToken(e.target.value.trim())} placeholder="t.me/…?start=" data-testid="s-token" /></Field>
            <div className="flex flex-wrap gap-2"><Button type="button" variant="ghost" disabled={pending} onClick={() => run({ kind: "start", text: token.split("start=").pop() })} data-testid="s-start">/start</Button>
              {(["uz", "ru", "en"] as const).map((l) => <Button key={l} type="button" variant="ghost" disabled={pending} onClick={() => run({ kind: "lang", lang: l })} data-testid={`s-lang-${l}`}>{l.toUpperCase()}</Button>)}
              <Button type="button" variant="ghost" disabled={pending} onClick={() => run({ kind: "text", text: "/stop" })} data-testid="s-stop">/stop</Button></div></div>
          <div className="space-y-2"><Field label={t("phone")} htmlFor="s-phone"><TextInput id="s-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+998 90 123 45 67" data-testid="s-phone" /></Field>
            <Field label={t("contactUser")} htmlFor="s-cuid" hint={t("contactUserHint")} optional><TextInput id="s-cuid" inputMode="numeric" value={cuid} onChange={(e) => setCuid(e.target.value.replace(/\D/g, ""))} data-testid="s-cuid" /></Field>
            <Button type="button" disabled={pending || !phone} onClick={() => run({ kind: "contact", phone, contactUserId: cuid ? Number(cuid) : undefined })} data-testid="s-share">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{t("share")}</Button></div>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run({ kind: "text", text }); setText(""); }}><TextInput value={text} onChange={(e) => setText(e.target.value)} aria-label={t("text")} placeholder={t("text")} data-testid="s-text" /><Button type="submit" variant="ghost" disabled={pending || !text} data-testid="s-send">{t("send")}</Button></form>
        </section>
        <section className="card p-5" aria-live="polite">
          <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-lg font-semibold">{t("chat", { id: chat })}</h2><button type="button" onClick={() => void refresh()} aria-label={t("refresh")} className="grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10"><RefreshCw className="h-4 w-4" /></button></div>
          {msgs.length === 0 ? <p className="text-muted" data-testid="sim-empty">{t("empty")}</p> : <ul className="space-y-2" data-testid="sim-messages">{msgs.map((m) => <li key={m.id} className="max-w-xl whitespace-pre-wrap break-words rounded-2xl bg-surface-2 p-3 text-sm" data-testid="sim-message"><span className="block text-xs font-semibold text-muted">{m.key} · {m.status === "SIMULATED" ? t("simulated") : m.status}</span>{m.text}</li>)}</ul>}
        </section>
      </div>
    </>
  );
}
