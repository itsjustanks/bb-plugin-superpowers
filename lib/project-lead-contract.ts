import { filings, fileRequest } from "./project-filing";
import { z } from "zod";
import { MAX_SWITCHES, threadIdPattern } from "./provider-sessions";
import { projectKey } from "./project-home";
import { PROJECT_LEADS_CHANNEL } from "./project-leads";

const revision=z.number().int().nonnegative();
const thread=z.string().regex(threadIdPattern);
const timestamp=z.number().int().nonnegative();
export const leadOrigins=z.array(z.object({from:thread,to:thread,originAt:timestamp}).strict()).max(MAX_SWITCHES);
export const leadState=z.object({
  revision,
  picks:z.array(z.object({projectId:projectKey,threadId:thread}).strict())
    .max(500).refine(rows=>new Set(rows.map(p=>p.projectId)).size===rows.length),
}).strict();

// One tagged read is shared by the list, open panes and their project tabs.
export const leadRpc={
  project_leads_get:{
    input:z.null(),
    output:leadState.extend({
      filings:filings.optional(),
      replacements:z.array(z.object({
        from:thread,to:thread,replaced:z.literal(true),separate:z.boolean(),originAt:timestamp.optional(),
      }).strict()).max(MAX_SWITCHES),
    }),
    tags:()=>[PROJECT_LEADS_CHANNEL],
  },
  project_place_set:{input:fileRequest,output:z.object({ok:z.boolean(),full:z.boolean().optional()}).strict()},
  project_lead_set:{
    input:z.object({revision,projectId:projectKey,threadId:thread.nullable()}).strict(),
    output:z.object({ok:z.boolean()}).strict(),
  },
};
