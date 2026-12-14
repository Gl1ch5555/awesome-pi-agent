import type { EconomySettings } from "../../core/economy-settings.ts";

const labels: Record<keyof EconomySettings, string> = {
	statistics: "Отчёт /usage",
	speed: "Скорость (токенов/с)",
	detailedStats: "Подробности над полем ввода",
	smartContext: "Сокращать старый контекст",
	readCache: "Кэшировать чтение файлов",
	adaptivePrompt: "Адаптировать инструкции",
	smartOutput: "Сокращать вывод инструментов",
	antiLoop: "Выявлять повторы действий",
	smartThinking: "Подбирать глубину рассуждений",
	lazyTools: "Загружать инструменты по запросу",
	smartMemory: "Подбирать записи из памяти",
	autoVerify: "Проверять изменения автоматически",
};

// Keep the generated single-file app intact. Use its JSX runtime and state rather
// than adding another EventSource, fetch interceptor or DOM mutation observer.
const components = `
function PiEconomy({settings,save,busy}) {
  return r.jsxs("section",{id:"pi-economy",children:[
    r.jsx("h3",{style:{fontWeight:600,marginBottom:6},children:"Экономия и статистика"}),
    r.jsx("div",{style:{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,240px),1fr))",columnGap:16},
      children:Object.entries(${JSON.stringify(labels)}).map(([key,label])=>r.jsxs("label",{
        style:{display:"flex",alignItems:"center",gap:10,minHeight:44,cursor:"pointer"},
        children:[r.jsx("input",{type:"checkbox",name:key,checked:settings[key],disabled:busy,
          style:{width:17,height:17,flexShrink:0,accentColor:"var(--pi-accent)"},
          onChange:event=>save({economy:{[key]:event.target.checked}})}),label]
      },key))})
  ]});
}
function PiInlineUsage({usage}) {
  const text=[usage?.speed,usage?.details].filter(Boolean).join(" · ");
  return text ? r.jsx("div",{id:"pi-inline-usage",style:{color:"var(--pi-muted)",textAlign:"center",
    padding:"4px 12px",fontSize:12,overflowWrap:"anywhere",fontVariantNumeric:"tabular-nums"},children:text}) : null;
}
async function piShowUsage() {
  const dialog=document.createElement("dialog");
  dialog.setAttribute("aria-label","Статистика сессии");
  dialog.style.cssText="margin:auto;padding:20px;background:var(--pi-bg);color:var(--pi-text);border:1px solid var(--pi-border);border-radius:16px;width:min(520px,92vw);max-height:80dvh;overflow:auto";
  const close=document.createElement("button");
  close.textContent="Закрыть";
  close.style.cssText="color:var(--pi-accent);padding:10px 0";
  close.onclick=()=>dialog.close();
  const content=document.createElement("pre");
  content.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.6";
  content.textContent="Загрузка статистики…";
  dialog.append(content,close);
  dialog.onclose=()=>dialog.remove();
  dialog.onclick=event=>{if(event.target===dialog)dialog.close()};
  document.body.append(dialog);
  dialog.showModal();
  try {
    const response=await fetch("/api/prompt",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:"/usage"})});
    if(!response.ok)throw Error();
    content.textContent=(await response.json()).report;
  } catch {content.textContent="Не удалось загрузить статистику."}
}
`;

export function embedWebEconomy(html: string): string {
	// SettingsModal: p = settings, ge = save, _ = saving. App: s = state,
	// U = setPrompt. Handle /usage before the send path clears attachments.
	const general = 'h==="general"?r.jsxs(r.Fragment,{children:[';
	const composer = 'r.jsx(_v,{prompt:w,';
	const send = 'const Ke=async R=>{const q=(R??w).trim();';
	return html
		.replace("function Ev({open:s,", () => `${components}function Ev({open:s,`)
		.replace(general, `${general}r.jsx(PiEconomy,{settings:p.economy,save:ge,busy:_}),`)
		.replace(composer, `r.jsx(PiInlineUsage,{usage:s.economyUsage}),${composer}`)
		.replace(send, `${send}if(q==="/usage"){U("");return piShowUsage()}`);
}
