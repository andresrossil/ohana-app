export type MaterialTab = "General" | "Inventario" | "Compras" | "Otros";
export default function MaterialTabs({value,onChange}:{value:MaterialTab;onChange:(tab:MaterialTab)=>void}) {
  const tabs: MaterialTab[] = ["General","Inventario","Compras","Otros"];
  return <div className="commercial-toggle material-tab-list" role="tablist" aria-label="Ficha del material">
    {tabs.map((tab,index)=><button key={tab} type="button" className="secondary" role="tab" aria-selected={value===tab}
      tabIndex={tab===value?0:-1} onClick={()=>onChange(tab)} onKeyDown={event=>{
        const offset=event.key==="ArrowRight"?1:event.key==="ArrowLeft"?-1:0;
        if(!offset)return;
        event.preventDefault();
        const target=(index+offset+tabs.length)%tabs.length;
        onChange(tabs[target]);
        event.currentTarget.parentElement?.querySelectorAll("button")[target]?.focus();
      }}>{tab}</button>)}
  </div>;
}
