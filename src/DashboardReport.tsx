import { DashboardTableContext } from "./sticky-table";
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { AppIcon } from "./AppIcon";

export default function DashboardReport({id,title,subtitle,icon,count,open,toggle,actions,children}:{
  id:string;title:string;subtitle?:string;icon:string;count?:number;open:boolean;
  toggle:()=>void;actions?:ReactNode;children:ReactNode;
}){
  return <section className="dashboard-surface dashboard-panel" id={`dashboard-${id}`} aria-labelledby={`dashboard-${id}-label`}>
    <header className="dashboard-report-header">
      <h2><button type="button" className="dashboard-panel-toggle" aria-expanded={open}
        aria-controls={`dashboard-${id}-content`} onClick={toggle}>
        <AppIcon name={icon}/>
        <span><strong id={`dashboard-${id}-label`}>{title}</strong>{subtitle&&<small>{subtitle}</small>}</span>
        {count!=null&&<span className="dashboard-count">{count}</span>}
        <ChevronDown size={18} aria-hidden="true"/>
      </button></h2>
      {actions}
    </header>
    <div id={`dashboard-${id}-content`} hidden={!open} className="dashboard-panel-content"><DashboardTableContext.Provider value>{children}</DashboardTableContext.Provider></div>
  </section>;
}
