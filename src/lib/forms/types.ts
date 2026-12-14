/**
 * Form builder model. A form is an ordered list of fields; the public page
 * shows one field per screen. Everything lives in JSON columns on `forms`.
 */

export const FORM_FIELD_TYPES = [
  "welcome",
  "name",
  "email",
  "short_text",
  "long_text",
  "phone",
  "date",
  "url",
  "document",
  "cpf",
  "cnpj",
  "number",
  "money",
  "address",
  "choice",
  "scale",
  "dropdown",
  "statement",
  "terms",
  "thankyou",
] as const;

export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];

export type FormChoiceOption = { id: string; label: string };

/** "Se a resposta for X, vá para Y". */
export type FormLogicRule = { optionId: string; goTo: string | "end" };

/** Where an answer lands in the CRM lead. */
export type FormCrmTarget = "none" | "name" | "email" | "phone" | "company" | "custom";

export type FormField = {
  id: string;
  type: FormFieldType;
  title: string;
  description?: string;
  required?: boolean;
  placeholder?: string;
  buttonLabel?: string;
  /** Image or YouTube/Vimeo URL shown above the question. */
  mediaUrl?: string;
  maxLength?: number;
  options?: FormChoiceOption[];
  allowMultiple?: boolean;
  allowOther?: boolean;
  randomize?: boolean;
  scaleMin?: number;
  scaleMax?: number;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
  termsText?: string;
  /** Thank-you screen: optional button that opens this address. */
  redirectUrl?: string;
  /** Thank-you screen: send the person there automatically. */
  autoRedirect?: boolean;
  logic?: FormLogicRule[];
  /** Thank-you screen: the lead enters the funnel at this stage instead of the form's. */
  crmStageId?: string;
  crmTarget?: FormCrmTarget;
  /** Contact custom field name when crmTarget = "custom". */
  crmFieldName?: string;
};

export type FormTheme = {
  buttonColor: string;
  questionColor: string;
  answerColor: string;
  backgroundColor: string;
  backgroundImage?: string;
  logoUrl?: string;
  font: string;
  radius: number;
  language: "pt-BR" | "en" | "es";
};

export type FormMetaMode = "stage_events" | "pixel" | "both" | "none";

export type FormSettings = {
  shareTitle?: string;
  shareDescription?: string;
  shareImage?: string;
  closed?: boolean;
  closedMessage?: string;
  /** Field that can only be answered once per value (e.g. e-mail). */
  uniqueFieldId?: string;
  metaMode?: FormMetaMode;
  pixelId?: string;
  showProgress?: boolean;
  hideBranding?: boolean;
};

export type FormRow = {
  id: string;
  account_id: string;
  title: string;
  slug: string;
  status: "draft" | "published";
  fields: FormField[];
  published_fields: FormField[] | null;
  theme: Partial<FormTheme>;
  settings: FormSettings;
  pipeline_id: string | null;
  stage_id: string | null;
  response_count: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

export const DEFAULT_THEME: FormTheme = {
  buttonColor: "#e10073",
  questionColor: "#1f2937",
  answerColor: "#e10073",
  backgroundColor: "#ffffff",
  font: "Inter",
  radius: 10,
  language: "pt-BR",
};

export function resolveTheme(theme: Partial<FormTheme> | null | undefined): FormTheme {
  return { ...DEFAULT_THEME, ...(theme ?? {}) };
}

export const FORM_FONTS = [
  "Inter",
  "Lato",
  "Poppins",
  "Montserrat",
  "Open Sans",
  "Roboto",
  "Nunito",
  "Raleway",
  "Work Sans",
  "DM Sans",
  "Manrope",
  "Playfair Display",
  "Merriweather",
  "Lora",
  "Space Grotesk",
  "Outfit",
] as const;

type FieldMeta = {
  label: string;
  /** Short tag shown in the question list. */
  tag: string;
  color: string;
  group: "contact" | "text" | "choice" | "screen";
  /** Collects an answer (screens like welcome/statement don't). */
  answers: boolean;
  defaultTitle: string;
  defaultCrm?: FormCrmTarget;
};

export const FIELD_META: Record<FormFieldType, FieldMeta> = {
  welcome: { label: "Boas-vindas", tag: "boas-vindas", color: "#0ea5e9", group: "screen", answers: false, defaultTitle: "Olá! Que bom ter você aqui." },
  name: { label: "Nome próprio", tag: "nome", color: "#8b5cf6", group: "contact", answers: true, defaultTitle: "Qual é o seu nome?", defaultCrm: "name" },
  email: { label: "E-mail", tag: "e-mail", color: "#2563eb", group: "contact", answers: true, defaultTitle: "Qual é o seu melhor e-mail?", defaultCrm: "email" },
  short_text: { label: "Resposta curta", tag: "texto", color: "#0891b2", group: "text", answers: true, defaultTitle: "" },
  long_text: { label: "Texto longo", tag: "texto longo", color: "#0d9488", group: "text", answers: true, defaultTitle: "" },
  phone: { label: "Telefone", tag: "telefone", color: "#e10073", group: "contact", answers: true, defaultTitle: "Qual é o seu WhatsApp?", defaultCrm: "phone" },
  date: { label: "Data", tag: "data", color: "#d97706", group: "text", answers: true, defaultTitle: "" },
  url: { label: "Link", tag: "link", color: "#4f46e5", group: "text", answers: true, defaultTitle: "" },
  document: { label: "Documento de identidade", tag: "documento", color: "#64748b", group: "contact", answers: true, defaultTitle: "Qual é o seu documento?" },
  cpf: { label: "CPF", tag: "cpf", color: "#475569", group: "contact", answers: true, defaultTitle: "Qual é o seu CPF?" },
  cnpj: { label: "CNPJ", tag: "cnpj", color: "#334155", group: "contact", answers: true, defaultTitle: "Qual é o CNPJ da empresa?" },
  number: { label: "Número", tag: "número", color: "#16a34a", group: "text", answers: true, defaultTitle: "" },
  money: { label: "Valor monetário", tag: "valor", color: "#15803d", group: "text", answers: true, defaultTitle: "" },
  address: { label: "Endereço", tag: "endereço", color: "#b45309", group: "contact", answers: true, defaultTitle: "Qual é o seu endereço?" },
  choice: { label: "Múltipla escolha", tag: "escolha", color: "#c026d3", group: "choice", answers: true, defaultTitle: "" },
  scale: { label: "Escala de satisfação", tag: "escala", color: "#ea580c", group: "choice", answers: true, defaultTitle: "De 0 a 10, quanto você nos recomendaria?" },
  dropdown: { label: "Seleção de lista", tag: "lista", color: "#9333ea", group: "choice", answers: true, defaultTitle: "" },
  statement: { label: "Mensagem", tag: "mensagem", color: "#64748b", group: "screen", answers: false, defaultTitle: "" },
  terms: { label: "Termos de uso", tag: "termos", color: "#0f766e", group: "screen", answers: true, defaultTitle: "Termos de uso" },
  thankyou: { label: "Agradecimento", tag: "agradecimento", color: "#059669", group: "screen", answers: false, defaultTitle: "Obrigado por participar!" },
};

export const ANSWERABLE_TYPES = FORM_FIELD_TYPES.filter((type) => FIELD_META[type].answers);

export function newFieldId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function createField(type: FormFieldType): FormField {
  const meta = FIELD_META[type];
  const field: FormField = {
    id: newFieldId(),
    type,
    title: meta.defaultTitle,
    required: meta.answers && type !== "long_text",
    crmTarget: meta.defaultCrm ?? (meta.answers ? "custom" : "none"),
  };
  if (type === "choice" || type === "dropdown") {
    field.options = [
      { id: newFieldId(), label: "Opção 1" },
      { id: newFieldId(), label: "Opção 2" },
    ];
  }
  if (type === "scale") {
    field.scaleMin = 0;
    field.scaleMax = 10;
    field.scaleMinLabel = "Nada provável";
    field.scaleMaxLabel = "Muito provável";
  }
  if (type === "terms") field.termsText = "Ao continuar, você concorda com a nossa política de privacidade.";
  if (type === "thankyou") field.description = "Sua resposta foi enviada. Em breve entraremos em contato.";
  if (type === "welcome") {
    field.description = "Leva menos de 1 minuto.";
    field.buttonLabel = "Começar";
  }
  return field;
}

/** A new form starts like Respondi: one question and the thank-you screen. */
export function starterFields(): FormField[] {
  return [createField("name"), createField("phone"), createField("email"), createField("thankyou")];
}

/** Lead field that stores an answer: the chosen name, or the question without mentions. */
export function answerFieldName(field: FormField): string {
  if (field.crmFieldName) return field.crmFieldName.trim().slice(0, 80);
  const clean = field.title
    .replace(/\s*@\[[a-z0-9]+\]\s*/g, " ")
    .replace(/,\s*([!?.])/g, "$1")
    .replace(/\s+([,!?.])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  return (clean || FIELD_META[field.type].label).slice(0, 80);
}
