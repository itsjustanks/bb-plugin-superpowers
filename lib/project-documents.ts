// Shared allowlist for the Context shortcuts, file browser and server.
// No arbitrary paths or additional workspace instruction files are writable.
export const rootGuides = ["AGENTS.md","DESIGN.md","README.md","SECURITY.md"] as const;
export type RootGuide = typeof rootGuides[number];
export type GuidePath = RootGuide | ".bb/AGENTS.md";

export function isClaudeProvider(id:string) {
  return id==="claude-code" || id==="acp-claude-acp";
}

export function isRootGuide(path:string):path is RootGuide {
  return rootGuides.some(name=>name===path);
}

export const documents = {
  "AGENTS.md": {
    label:"Agent instructions", icon:"GitBranch",
    description:"Explain how to work here. Include the commands that verify a change and any actions that need approval.",
    title:"Agent instructions", sections:["Project structure","Setup and commands","Working agreements","Checks before completion"],
  },
  "DESIGN.md": {
    label:"Design system", icon:"Palette",
    description:"Describe the visual language, interaction patterns and accessibility checks for this project.",
    title:"Design system", sections:["Design principles","Type and color","Layout and spacing","Components and states","Accessibility and responsive behavior"],
  },
  "README.md": {
    label:"Getting started", icon:"FileText",
    description:"Help a new contributor understand the project, run it locally and verify their setup.",
    title:"Project overview", sections:["Requirements","Getting started","Usage","Testing","Contributing"],
  },
  "SECURITY.md": {
    label:"Security policy", icon:"shield",
    description:"Document supported versions and how to report issues privately. Leave credentials and vulnerability details out.",
    title:"Security policy", sections:["Supported versions","Private reporting channel","What to include in a report","Response and disclosure process"],
  },
} as const satisfies Record<RootGuide,{label:string;icon:string;description:string;title:string;sections:readonly string[]}>;

export function guideOutline(file:RootGuide) {
  const {title,sections}=documents[file];
  return ["# "+title,...sections.map(section=>"## "+section)].join("\n\n")+"\n";
}
