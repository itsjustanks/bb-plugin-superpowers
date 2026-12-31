import { useEffect, useState, type ReactNode } from "react";
import {
  experimental_FilePreview as FilePreview, experimental_useTabVisible as useTabVisible,
  type ExperimentalLiveFileTarget, type PluginFileOpenerProps,
} from "@get-bb/plugin-sdk/app";
import { autoHtmlLimit, htmlRoute, htmlSize, nativeHtmlLimit } from "@/lib/html-preview";
import { Icon } from "./ui/icon";
import "./html-preview.css";

export function HtmlOpener({ source, path, Original, experimental_lineRange }: PluginFileOpenerProps) {
  const visible = useTabVisible();
  const route = !experimental_lineRange && htmlRoute(path, source);
  if (!route) return <Original/>;
  return <Report key={route} path={path} route={route} visible={visible} native={<Original/>}/>;
}

// Project Files also runs in places where BB declines a panel tab.
// Its renderPreview callback must not replace an HTML page with a <pre>.
export function EmbeddedFile({ target }: { target: ExperimentalLiveFileTarget }) {
  const route = htmlRoute(target.path, target);
  const native = <FilePreview target={target} renderPreview={({ content }) => route
    ? <Frame route={route} name={target.path}/> : <pre>{content}</pre>}/>;
  if (!route) return native;
  return <Report key={route} path={target.path} route={route} visible native={native}/>;
}

function Frame({ route, name }: { route:string; name:string }) {
  return <iframe className="sp-html-frame" title={"Preview of " + name} sandbox="allow-scripts"
    referrerPolicy="no-referrer" src={route}/>;
}

type Props = { path: string; route: string; visible: boolean; native: ReactNode };

function Report({ path, route, visible, native }: Props) {
  const [size, setSize] = useState<number | null>();
  const [source, showSource] = useState(false);
  const [confirmed, confirm] = useState(false);
  useEffect(() => {
    if (!visible || size !== undefined) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => controller.abort(), 10000);
    let current = true;
    void htmlSize(route, signal).then(
      result => { if (current) setSize(result ?? null); },
      () => { if (current) setSize(null); },
    ).finally(() => clearTimeout(timer));
    return () => { current = false; clearTimeout(timer); controller.abort(); };
  }, [visible, route, size]);

  if (size === undefined) return visible ? <p className="sp-html-state" role="status">Opening preview…</p> : null;
  if (!size || size <= nativeHtmlLimit) return native;

  const name = path.replaceAll("\\", "/").split("/").at(-1)!;
  return <div className="sp-html">
    <div className="sp-html-bar">
      <span title={path}>{name}</span>
      <div role="group" aria-label="HTML view">
        <button type="button" aria-pressed={!source} onClick={() => showSource(false)}>Preview</button>
        <button type="button" aria-pressed={source} onClick={() => showSource(true)}>Source</button>
      </div>
      {!source && <button type="button" aria-label="Refresh preview" title="Refresh preview" onClick={() => {
        setSize(undefined); confirm(false);
      }}><Icon name="ArrowReloadHorizontal" className="size-4"/></button>}
    </div>
    {source ? <div className="sp-html-source">{native}</div> : size > autoHtmlLimit && !confirmed ?
      <div className="sp-html-state">
        <p>This report is {Math.ceil(size / 1048576)} MiB. It may take a while to display.</p>
        <button type="button" onClick={() => confirm(true)}>Load preview</button>
      </div> : visible && <Frame route={route} name={name}/>}
  </div>;
}
