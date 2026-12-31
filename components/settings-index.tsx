import { useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";
import { version } from "../package.json";
import { SETTINGS } from "@/lib/settings";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { Icon } from "./ui/icon";

const groups = {
  device: "This device", chats: "Chats", projects: "Projects & pins", agents:"Agents", bots: "Bots", tools: "Tools", setup: "Setup",
};
type Group = keyof typeof groups;
const choices = {...groups, all:"All settings"};
type Choice = keyof typeof choices;
const ids = Object.keys(choices) as Choice[];
const help:Partial<Record<Choice,string>> = {
  chats:"Shared defaults for chat rows, provider switches and subthreads.",
  projects:"Shared sidebar layout. This device can override the view and row size.",
  agents:"Instructions and skill suggestions on this server apply to new agent sessions. Running sessions keep their current instructions.",
  tools:"Manage connected services and in-chat results on this server.",
  bots:"Manage pinned chats, email and phone notifications.",
};
const buckets = {
  projectOrchestrators:"agents", claudeProjectGuide:"agents", projects:"projects", pinsOutsideProjects:"projects", stickyHeadings:"projects", alphabeticalPins:"projects",
  sectionFolders:"projects", archiveFolder:"projects", folderLayout:"projects", phoneFolderLayout:"projects", folderNames:"projects",
  assistantThreadId:"bots", agentMailApiKey:"bots",
  preferMcpViews:"tools", suggestTaskPlans:"agents", mediaStudioSkill:"agents",
  groupProviderSwitches:"chats", replaceProviderSwitches:"chats", childArchiveBar:"chats", mainChats:"chats",
  foldChildren:"chats", expandChildren:"chats", childProviders:"chats", hideQuietAfterDays:"chats",
  language:"chats", compactSearch:"chats", density:"chats", avatar:"chats",
} satisfies Record<keyof typeof SETTINGS, Group>;

const pages: Partial<Record<Choice, string[]>> = {
  chats: ["Appearance", "Subthreads", "Providers"],
  projects: ["Projects", "Folders"],
  bots: ["Shortcuts", "Email", "Phone"],
};
const sections: Partial<Record<keyof typeof SETTINGS, string>> = {
  childArchiveBar:"Subthreads", mainChats:"Subthreads", foldChildren:"Subthreads",
  expandChildren:"Subthreads", childProviders:"Subthreads",
  groupProviderSwitches:"Providers", replaceProviderSwitches:"Providers",
  sectionFolders:"Folders", archiveFolder:"Folders", folderLayout:"Folders", phoneFolderLayout:"Folders",
  folderNames:"Folders", agentMailApiKey:"Email",
};

// BB owns the form, including its native secret field. Only map our own known
// settings labels to groups. Never inspect inputs, saved values or credentials.
const fields = new Map(Object.entries(SETTINGS).map(([key, field]) => {
  const group = buckets[key as keyof typeof buckets];
  const page = sections[key as keyof typeof SETTINGS] ?? pages[group]?.[0];
  return [field.label as string, { group, page, text: [field.label, field.description, groups[group], page].join(" ").toLowerCase() }];
}));
const keywords = {
  device:"sidebar threads projects compact scale size density spacing work so far composer since visit history shortcuts topic brief browser mentions",
  bots:"phone mobile device notifications alerts messages voicemail callbacks",
  tools:"providers host user servers mcp gateway connections",
  setup:"appearance sidebar navigation extensions plugins skills gen ui setup install files html preview browser default opener",
};

export function settingsPanel(group: keyof typeof keywords, Panel: ComponentType) {
  return function PanelSlot() {
    return <div data-sp-settings-panel={group}><Panel/></div>;
  };
}

const custom = '[data-testid="plugin-settings-sections"]';
const detail = '[data-testid="plugin-detail-superpowers"]';

// BB 0.52 puts the generated fields above plugin slots. Project a small
// navigator before that form. If the host changes, leave its full form usable.
export function SettingsIndex() {
  const marker = useRef<HTMLSpanElement>(null);
  const [mount, setMount] = useState<HTMLElement>();
  const scope = usePortalScopeProps();
  useLayoutEffect(() => {
    const slot = marker.current?.closest(custom);
    const root = slot?.parentElement;
    if (!slot || !root?.matches(detail) || root.querySelector("[data-sp-settings-index]")) return;
    const target = document.createElement("div");
    target.setAttribute("data-sp-settings-index", "");
    root.prepend(target);
    setMount(target);
    return () => target.remove();
  }, []);
  return <><span hidden ref={marker}/>
    {mount && createPortal(<div {...scope}><IndexControls host={mount}/></div>, mount)}
  </>;
}

function IndexControls({ host }: { host: HTMLElement }) {
  const [group, select] = useState<Choice>(() => location.hash || location.search ? "all" : "device");
  const [section, setSection] = useState<string>();
  const page = section ?? pages[group]?.[0];
  const pick=(id:Choice)=>{select(id);setSection(undefined);search("");};
  const [term, search] = useState("");
  const [count, total] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const query = term.trim().toLowerCase();
  useLayoutEffect(() => {
    const root = host.parentElement;
    if (!root?.matches(detail)) return;
    const expanded = new Set<HTMLDetailsElement>();
    const hidden = new Set<HTMLElement>();
    function restore() {
      for (const el of hidden) el.hidden = false;
      hidden.clear();
      for(const item of expanded)item.open=false;
      expanded.clear();
    }
    const hide = (el: HTMLElement) => {
      if (!el.hidden) { el.hidden = true; hidden.add(el); }
    };
    function filter() {
      restore();
      if (!root || !host.isConnected) return;
      let found = 0;
      const matches = (item: Group, text: string, subpage?: string) => query ? query.split(/\s+/).every(word=>text.includes(word))
        : group === "all" || (item === group && subpage === page);
      for (const block of root.children) {
        if (!(block instanceof HTMLElement) || block === host) continue;
        if (block.matches(custom)) {
          for (const section of block.children) {
            if (!(section instanceof HTMLElement)) continue;
            const own = section.querySelector("[data-sp-settings-panel]");
            const kind = own?.getAttribute("data-sp-settings-panel");
            if (!own || !kind || !Object.hasOwn(keywords,kind)) continue;
            const key = kind as keyof typeof keywords;
            const panels=own.querySelectorAll<HTMLDetailsElement>("details[data-sp-options]");
            const panelPage = key === "bots" ? "Phone" : undefined;
            const hit = matches(key, groups[key].toLowerCase()+" "+keywords[key],panelPage);
            const sections=[...panels].filter(p=>matches(key,p.dataset.spOptions??"",panelPage));
            if (hit || sections.length) {
              found++;
              if(query && sections.length){
                for(const part of own.querySelectorAll<HTMLElement>("[data-sp-overview]"))hide(part);
                for(const panel of panels) {
                  if(!sections.includes(panel))hide(panel);
                  else if(!panel.open){panel.open=true;expanded.add(panel);}
                }
              }
            } else hide(section);
          }
        } else {
          const rows = block.querySelectorAll<HTMLElement>("[data-settings-anchor]");
          if (!rows.length) continue;
          let allHidden = true;
          for (const row of rows) {
            const field = fields.get(row.getAttribute("data-settings-anchor") ?? "");
            if (!field) { allHidden = false; continue; }
            if (matches(field.group, field.text, field.page)) { allHidden = false; found++; }
            else hide(row);
          }
          // Only collapse the entire card for a known field-only wrapper.
          const list = rows[0]?.parentElement;
          if (allHidden && list?.parentElement === block && block.children.length === 1 &&
              list.children.length === rows.length && [...rows].every(row=>row.parentElement === list)) hide(block);
        }
      }
      total(found);
    }
    filter();
    // A delayed plugin slot can mount after the form. Never watch text,
    // field attributes or changes inside a control.
    const observer = new MutationObserver(changes => {
      if (changes.some(change=>[...change.addedNodes,...change.removedNodes].some(n=>
        n instanceof HTMLElement && (n.matches("[data-settings-anchor],[data-sp-settings-panel]") ||
        n.querySelector("[data-settings-anchor],[data-sp-settings-panel]"))))) filter();
    });
    observer.observe(root,{childList:true,subtree:true});
    return () => { observer.disconnect(); restore(); };
  },[group, page, query, host]);
  return <div className="sp-pref-index">
    <div className="sp-pref-search">
      <label><Icon name="Search"/><input ref={input} type="search" value={term} aria-label="Find a Superpowers setting"
        placeholder="Find a setting" maxLength={80} onChange={e=>search(e.target.value)}
        onKeyDown={e=>{if(e.key==="Escape" && term){e.preventDefault();e.stopPropagation();search("");}}}/></label>
      <span title="Loaded Superpowers version">v{version}</span>
    </div>
    <div role="group" aria-label="Superpowers settings">
      {ids.map(id=><button key={id} type="button"
        aria-pressed={!query && group===id} onClick={()=>pick(id)}>
        {choices[id]}
      </button>)}
    </div>
    <label className="sp-pref-compact">
      <Icon name="SlidersHorizontal"/>
      <select aria-label="Settings section" value={query?"search":group}
        onChange={event=>{
          const id=event.target.value;
          if(Object.hasOwn(choices,id))pick(id as Choice);
        }}>
        {query && <option value="search" disabled>Search results</option>}
        {ids.map(id=><option value={id} key={id}>{choices[id]}</option>)}
      </select>
      <Icon name="ChevronDown"/>
    </label>
    {!query && pages[group] && <nav className="sp-pref-pages" aria-label={choices[group]+" settings"}>
      {pages[group].map(title=><button type="button" key={title} aria-pressed={page===title}
        onClick={()=>setSection(title)}>{title}</button>)}
    </nav>}
    {!query && help[group] && <p className="sp-pref-help">{help[group]}</p>}
    {query && <p role="status">{!count?"No matching settings":count===1?"1 matching setting or section":count+" matching settings and sections"}
      <button type="button" onClick={()=>{search("");input.current?.focus();}}>Clear search</button></p>}
  </div>;
}
