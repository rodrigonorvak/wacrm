/**
 * Sends the contents of a message step and saves what the person answers.
 * When to send, wait and go on is decided in ./engine.ts.
 */
import { sendFlowButtons, sendFlowCards, sendFlowMedia, sendFlowOptions, sendFlowText } from "@/lib/instagram/flow-send";
import type { SentButton } from "@/lib/whatsapp/interactive";
import type { supabaseAdmin } from "./admin-client";
import { fillText, readAnswer, usesPersonalData, type PersonalData } from "./answers";
import {
  ANSWERS, buttonsOf, textLimit,
  type CardsBlock, type MessageBlock, type MessageButton, type QuestionBlock, type QuickReply,
} from "./message";
import {
  cardText, engineSendCards, engineSendInteractiveButtons, engineSendInteractiveList, engineSendLink, engineSendMedia, engineSendText,
} from "./meta-send";
import type { FlowRunRow, SystemField } from "./types";

type AdminClient = ReturnType<typeof supabaseAdmin>;
type Sent = { whatsapp_message_id: string };

const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://crm.malybo.com.br").replace(/\/+$/, "");

export async function loadPersonalData(db: AdminClient, run: FlowRunRow): Promise<PersonalData | null> {
  const [contact, values] = await Promise.all([
    db.from("contacts").select("name, phone, email, company").eq("id", run.contact_id!).eq("account_id", run.account_id).maybeSingle(),
    db.from("contact_custom_values").select("value, custom_fields!inner(field_name, account_id)")
      .eq("contact_id", run.contact_id!).eq("custom_fields.account_id", run.account_id),
  ]);
  if (contact.error || values.error) console.error("[flows] personal data:", (contact.error ?? values.error)!.message);
  if (!contact.data) return null;
  const { name, phone, email, company } = contact.data as Partial<Record<SystemField, string | null>>;
  const rows = (values.data ?? []) as unknown as { value: string | null; custom_fields: { field_name: string } }[];
  return {
    name: name ?? "", phone: phone ?? "", email: email ?? "", company: company ?? "",
    fields: new Map(rows.map((row) => [row.custom_fields.field_name.trim().toLowerCase(), row.value ?? ""])),
  };
}

/** Fills names and answers in. Contact data is read again for each content: an answer may have changed it. */
async function filler(db: AdminClient, run: FlowRunRow, texts: (string | undefined)[]) {
  const data = texts.some((text) => text && usesPersonalData(text)) ? await loadPersonalData(db, run) : null;
  return (text: string | undefined, max: number, count: (text: string) => number = (value) => value.length) => {
    let filled = fillText(text ?? "", run.vars, data);
    // The text itself was checked before publishing; only a long name or answer gets here.
    while (count(filled) > max) filled = [...filled].slice(0, -1).join("");
    return filled;
  };
}

/** The address people receive, which counts the click. */
async function sentButtons(db: AdminClient, run: FlowRunRow, buttons: MessageButton[]): Promise<SentButton[]> {
  return Promise.all(buttons.map(async ({ id, title, action, url }) => {
    if (action !== "url") return { id, title };
    const target = url!.trim();
    const { data: code, error } = await db.rpc("ensure_flow_link", {
      p_account_id: run.account_id, p_flow_id: run.flow_id, p_button_id: id, p_url: target,
    });
    // Without the count, but the person still gets there.
    if (error || !code) console.error("[flows] link not counted:", error?.message);
    return { id, title, url: code ? `${siteUrl()}/l/${code}` : target };
  }));
}

/** Null when there was nothing to say, such as a text that is only an empty field. */
export async function sendBlock(
  db: AdminClient,
  run: FlowRunRow,
  block: Exclude<MessageBlock, { kind: "delay" }>,
  quickReplies: QuickReply[] = [],
): Promise<Sent | null> {
  const instagram = run.channel === "instagram";
  const base = {
    accountId: run.account_id, userId: run.user_id, conversationId: run.conversation_id!, contactId: run.contact_id!,
  };
  const ig = { ...base, comment: run.comment };
  switch (block.kind) {
    case "text": {
      const { max, count } = textLimit(run.channel, buttonsOf(block).length > 0);
      const text = (await filler(db, run, [block.text]))(block.text, max, count);
      const buttons = await sentButtons(db, run, buttonsOf(block));
      if (!text.trim() && !buttons.length && !quickReplies.length) return null;
      const body = text.trim() ? text : "…";
      if (instagram) {
        if (buttons.length) return sendFlowButtons({ ...ig, text: body, buttons });
        if (quickReplies.length) return sendFlowOptions({ ...ig, bodyText: body, buttons: quickReplies.map(({ id, title }) => ({ id, title })) });
        return sendFlowText({ ...ig, text: body });
      }
      const [first] = buttons;
      if (first?.url) return engineSendLink({ ...base, bodyText: body, button: { ...first, url: first.url } });
      if (first) return engineSendInteractiveButtons({ ...base, bodyText: body, buttons });
      return engineSendText({ ...base, text: body });
    }
    case "image": case "video": case "audio": case "document": {
      const caption = block.caption?.trim() ? (await filler(db, run, [block.caption]))(block.caption, 1024) : undefined;
      return instagram
        ? sendFlowMedia({ ...ig, kind: block.kind, link: block.url })
        : engineSendMedia({ ...base, kind: block.kind, link: block.url, caption, filename: block.kind === "document" ? block.filename || undefined : undefined });
    }
    case "card": case "gallery": return sendCards(db, run, block, base, ig);
    case "question": return sendQuestion(db, run, block, block.text);
  }
}

async function sendCards(
  db: AdminClient, run: FlowRunRow, block: CardsBlock,
  base: { accountId: string; userId: string; conversationId: string; contactId: string },
  ig: typeof base & Pick<FlowRunRow, "comment">,
): Promise<Sent> {
  const fill = await filler(db, run, [block.text, ...block.cards.flatMap(({ title, subtitle }) => [title, subtitle])]);
  const cards = await Promise.all(block.cards.map(async (card) => ({
    title: fill(card.title, 80).trim() || "…",
    subtitle: fill(card.subtitle, 80),
    image: card.image || undefined,
    buttons: await sentButtons(db, run, card.buttons),
  })));
  if (run.channel === "instagram") return sendFlowCards({ ...ig, cards });
  if (block.kind === "gallery") return engineSendCards({ ...base, bodyText: fill(block.text, 1024).trim() || "…", cards });
  const [{ title, subtitle, image, buttons }] = cards;
  const bodyText = cardText(title, subtitle);
  const [first] = buttons;
  return first.url
    ? engineSendLink({ ...base, bodyText, imageUrl: image, button: { ...first, url: first.url } })
    : engineSendInteractiveButtons({ ...base, bodyText, imageUrl: image, buttons });
}

/** `text` is the question, or what to say when the answer was not valid. */
export async function sendQuestion(db: AdminClient, run: FlowRunRow, block: QuestionBlock, text: string): Promise<Sent> {
  const instagram = run.channel === "instagram";
  const options = block.answer === "choice" ? block.options.map(({ id, title }) => ({ id, title })) : [];
  const { max, count } = textLimit(run.channel, options.length > 0 && !instagram);
  const body = (await filler(db, run, [text]))(text, max, count).trim() || "…";
  const base = {
    accountId: run.account_id, userId: run.user_id, conversationId: run.conversation_id!, contactId: run.contact_id!,
  };
  if (instagram) {
    return options.length
      ? sendFlowOptions({ ...base, comment: run.comment, bodyText: body, buttons: options })
      : sendFlowText({ ...base, comment: run.comment, text: body });
  }
  if (options.length > 3) {
    return engineSendInteractiveList({
      ...base, bodyText: body, buttonLabel: "Ver opções", sections: [{ rows: options }],
    });
  }
  return options.length ? engineSendInteractiveButtons({ ...base, bodyText: body, buttons: options }) : engineSendText({ ...base, text: body });
}

export const retryText = (block: QuestionBlock) => block.error_text.trim() || ANSWERS[block.answer].error;

/** The value to keep, or null when the message does not answer the question. "choice" is matched by the caller. */
export async function answerValue(
  db: AdminClient, run: FlowRunRow, block: QuestionBlock, text: string, messageId: string,
): Promise<string | null> {
  if (block.answer !== "image") return readAnswer(block.answer, text);
  const { data, error } = await db.from("messages").select("media_url")
    .eq("conversation_id", run.conversation_id!).eq("message_id", messageId).eq("content_type", "image").maybeSingle();
  if (error) console.error("[flows] image answer:", error.message);
  const url = (data as { media_url: string | null } | null)?.media_url;
  if (!url) return null;
  return url.startsWith("/") ? siteUrl() + url : url;
}

/** Writes the answer on the contact. Throws, so the caller can record why it was not saved. */
export async function saveAnswer(db: AdminClient, run: FlowRunRow, block: QuestionBlock, value: string): Promise<void> {
  const { save_to } = block;
  if (!save_to?.key) return;
  let saved = value;
  if (save_to.type === "system" && save_to.key === "name" && block.answer === "last_name") {
    const { data } = await db.from("contacts").select("name").eq("id", run.contact_id!).eq("account_id", run.account_id).maybeSingle();
    const first = (data as { name: string | null } | null)?.name?.trim().split(/\s+/)[0];
    saved = first ? `${first} ${value}` : value;
  }
  return saveField(db, run, save_to, saved);
}

/** An empty value clears the field. */
export async function saveField(db: AdminClient, run: FlowRunRow, save_to: { type: string; key: string }, value: string): Promise<void> {
  if (save_to.type === "custom") {
    const { data: field, error } = await db.from("custom_fields").select("id")
      .eq("id", save_to.key).eq("account_id", run.account_id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!field) throw new Error("field_not_found");
    if (!value) {
      const { error: clearError } = await db.from("contact_custom_values").delete()
        .eq("contact_id", run.contact_id!).eq("custom_field_id", save_to.key);
      if (clearError) throw new Error(clearError.message);
      return;
    }
    const { error: saveError } = await db.from("contact_custom_values").upsert(
      { contact_id: run.contact_id!, custom_field_id: save_to.key, value }, { onConflict: "contact_id,custom_field_id" },
    );
    if (saveError) throw new Error(saveError.message);
    return;
  }
  if (!["name", "phone", "email", "company"].includes(save_to.key)) throw new Error("field_not_found");
  if (save_to.key === "name" && !value) throw new Error("name_cannot_be_empty");
  if (save_to.key === "phone") {
    // The phone of who talks on WhatsApp is the address of the conversation.
    const { data, error } = await db.from("conversations").select("id")
      .eq("account_id", run.account_id).eq("contact_id", run.contact_id!).eq("channel", "whatsapp").limit(1);
    if (error) throw new Error(error.message);
    if (data?.length) throw new Error("phone_in_use_by_whatsapp");
  }
  const { error } = await db.from("contacts").update({ [save_to.key]: value || null })
    .eq("id", run.contact_id!).eq("account_id", run.account_id);
  if (error) throw new Error(error.message);
}
