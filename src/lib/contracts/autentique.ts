const ENDPOINT = 'https://api.autentique.com.br/v2/graphql';

export class AutentiqueError extends Error {}

interface GraphQLResult<T> {
  data?: T;
  errors?: { message?: string; extensions?: { validation?: Record<string, string[]> } }[];
}

function errorMessage(result: GraphQLResult<unknown>, status: number): string {
  const first = result.errors?.[0];
  const validation = first?.extensions?.validation;
  if (validation) return Object.entries(validation).map(([field, codes]) => `${field}: ${codes.join(', ')}`).join('; ');
  return first?.message || `Autentique respondeu ${status}`;
}

async function gql<T>(apiKey: string, query: string, variables?: Record<string, unknown>): Promise<T> {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    cache: 'no-store',
  });
  const result = (await response.json().catch(() => ({}))) as GraphQLResult<T>;
  if (!response.ok || result.errors?.length || !result.data) {
    throw new AutentiqueError(errorMessage(result, response.status));
  }
  return result.data;
}

/** Valid key = the API accepts us (a schema error still means authenticated). */
export async function autentiquePing(apiKey: string): Promise<void> {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'query { me { id name } }' }),
    cache: 'no-store',
  });
  const result = (await response.json().catch(() => ({}))) as GraphQLResult<unknown>;
  const message = result.errors?.[0]?.message ?? '';
  if (response.status === 401 || response.status === 403 || /unauthenticated|unauthorized|token/i.test(message)) {
    throw new AutentiqueError('Chave da Autentique recusada');
  }
}

export interface CreatedDocument {
  id: string;
  signatures: { public_id: string; email: string | null; link: { short_link: string } | null }[];
}

/** Uploads the PDF and adds both parties as signers (Autentique e-mails them). */
export async function createDocument(input: {
  apiKey: string;
  sandbox: boolean;
  name: string;
  message: string;
  pdf: Uint8Array;
  signerEmails: string[];
}): Promise<CreatedDocument> {
  const query = `mutation CreateDocumentMutation($document: DocumentInput!, $signers: [SignerInput!]!, $file: Upload!) {
    createDocument(${input.sandbox ? 'sandbox: true, ' : ''}document: $document, signers: $signers, file: $file) {
      id
      signatures { public_id email link { short_link } }
    }
  }`;
  const operations = {
    query,
    variables: {
      document: { name: input.name, message: input.message, refusable: true },
      signers: input.signerEmails.map((email) => ({ email, action: 'SIGN' })),
      file: null,
    },
  };
  const form = new FormData();
  form.append('operations', JSON.stringify(operations));
  form.append('map', JSON.stringify({ file: ['variables.file'] }));
  form.append('file', new Blob([input.pdf as BlobPart], { type: 'application/pdf' }), 'contrato.pdf');
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${input.apiKey}` },
    body: form,
    cache: 'no-store',
  });
  const result = (await response.json().catch(() => ({}))) as GraphQLResult<{ createDocument: CreatedDocument }>;
  if (!response.ok || result.errors?.length || !result.data?.createDocument) {
    throw new AutentiqueError(errorMessage(result, response.status));
  }
  return result.data.createDocument;
}

export async function signatureLink(apiKey: string, publicId: string): Promise<string | null> {
  try {
    const data = await gql<{ createLinkToSignature: { short_link: string } | null }>(
      apiKey,
      'mutation Link($id: UUID!) { createLinkToSignature(public_id: $id) { short_link } }',
      { id: publicId },
    );
    return data.createLinkToSignature?.short_link ?? null;
  } catch {
    // Some schemas type public_id as String; retry inline.
    try {
      const data = await gql<{ createLinkToSignature: { short_link: string } | null }>(
        apiKey,
        `mutation { createLinkToSignature(public_id: ${JSON.stringify(publicId)}) { short_link } }`,
      );
      return data.createLinkToSignature?.short_link ?? null;
    } catch {
      return null;
    }
  }
}

export interface DocumentStatus {
  signatures: { email: string | null; signed: string | null; rejected: string | null }[];
}

export async function documentStatus(apiKey: string, documentId: string): Promise<DocumentStatus> {
  const data = await gql<{
    document: { signatures: { email: string | null; user: { email: string | null } | null; signed: { created_at: string } | null; rejected: { created_at: string } | null }[] } | null;
  }>(
    apiKey,
    `query { document(id: ${JSON.stringify(documentId)}) { signatures { email user { email } signed { created_at } rejected { created_at } } } }`,
  );
  if (!data.document) throw new AutentiqueError('Documento não encontrado na Autentique');
  return {
    signatures: data.document.signatures.map((signature) => ({
      email: (signature.email ?? signature.user?.email ?? null)?.toLowerCase() ?? null,
      signed: signature.signed?.created_at ?? null,
      rejected: signature.rejected?.created_at ?? null,
    })),
  };
}
