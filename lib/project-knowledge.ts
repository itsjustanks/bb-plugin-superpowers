import { z } from "zod";
import { projectKey } from "./project-home";

export const PROJECT_KNOWLEDGE="/project-knowledge";
export const FILE_BYTES=64*1024, LIBRARY_BYTES=512*1024, FILE_COUNT=16;
export const EXCERPT_LIMIT=1200;
export const ACCEPT_FILES=".txt,.md,.csv,.json,.mdx";
export const byteLength=(text:string)=>new TextEncoder().encode(text).length;

// Only a display name, never a path. Compare normalized names on both sides
// so differently cased or composed copies cannot shadow an existing file.
const sensitive=/(?:^|[. _-])(?:env|secrets?|credentials?|passwords?|private[-_ ]?key|id_rsa|id_ed25519|api[-_ ]?keys?|tokens?)(?:[. _-]|$)/i;
export const knowledgeName=z.string().max(128).normalize().refine(name=>
  /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._()\-]*\.(?:txt|md|csv|json|mdx)$/iu.test(name) &&
  !name.includes("..") && !sensitive.test(name));

// Check decoded JSON strings too. Escapes can otherwise carry NUL or an
// unpaired surrogate past the fatal UTF-8 decoder at the transport boundary.
const controls=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u;
const credentials=/-----BEGIN [^-\n]*PRIVATE KEY-----|\b(?:password|api[_ -]?key|access[_ -]?token|secret)["']?\s*[:=]\s*["']?[^\s"']{5,}/i;
export const knowledgeText=z.string().max(FILE_BYTES).refine(text=>
  !!text.trim() && !controls.test(text) && !credentials.test(text) && byteLength(text)<=FILE_BYTES);

const target={id:z.string().regex(/^[a-f0-9]{32}$/),digest:z.string().regex(/^[a-f0-9]{64}$/)};
const meta=z.object({...target,name:knowledgeName,bytes:z.number().int().positive().max(FILE_BYTES)}).strict();
export const knowledgeIndex=z.object({projectId:projectKey,files:z.array(meta).max(FILE_COUNT)}).strict();
export const knowledgeDetail=meta.extend({projectId:projectKey,text:knowledgeText}).refine(file=>byteLength(file.text)===file.bytes);
export const knowledgeRequest=z.discriminatedUnion("action",[
  z.object({action:z.literal("list"),projectId:projectKey}).strict(),
  z.object({action:z.literal("upload"),projectId:projectKey,name:knowledgeName,text:knowledgeText}).strict(),
  z.object({action:z.literal("read"),projectId:projectKey,...target}).strict(),
  z.object({action:z.literal("remove"),projectId:projectKey,...target,confirm:z.literal(true)}).strict(),
]);
export type KnowledgeRequest=z.infer<typeof knowledgeRequest>;
// A separate owner review can show metadata and remove one confirmed file.
// It cannot retrieve content or add files outside a live project.
export const knowledgeReviewRequest=z.discriminatedUnion("action",[
  z.object({action:z.literal("review"),after:projectKey.optional()}).strict(),
  z.object({action:z.literal("remove-unlisted"),projectId:projectKey,...target,confirm:z.literal(true)}).strict(),
]);
export const knowledgeReview=z.object({index:knowledgeIndex.nullable(),more:z.boolean()}).strict();
export type ReviewRequest=z.infer<typeof knowledgeReviewRequest>;
export type ReviewPage=z.infer<typeof knowledgeReview>;
export type ReferenceFile=z.infer<typeof meta>;
export const usedBytes=(files:ReferenceFile[])=>files.reduce((sum,file)=>sum+file.bytes,0);
