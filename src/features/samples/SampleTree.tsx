import { useSampleOrder } from './useSampleOrder';
import type { Placement } from './useSampleOrder';
import { useMemo, useState } from 'react';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { Chevron, MoreIcon, SidebarIcon } from '../../components/Icons';
import Menu from '../../components/Menu';
import ResizableSidebar from '../../components/ResizableSidebar';
import type { Sample, Snapshot } from '../../types';
import type { RecordDraft } from './RecordEditor';

export type Transfer = {sample:Sample; mode:'move'|'copy'; id:string};
interface Props {
  rename?:{id:string; form:ReactNode};
  data: Snapshot;
  query: string;
  setQuery: (query:string)=>void;
  selectedId: string | null;
  expanded: string[];
  setExpanded: Dispatch<SetStateAction<string[]>>;
  busy: boolean;
  onSelect: (id:string)=>void;
  onPlace: (change:Placement)=>void;
  onHide: ()=>void;
  editRecord: (draft:RecordDraft)=>void;
  askDelete: (target:{entity:'project'|'sample';id:string;name:string})=>void;
  setTransfer: (draft:Transfer)=>void;
}
export default function SampleTree({rename,data,query,setQuery,selectedId,expanded,setExpanded,busy,onSelect,onPlace,onHide,editRecord,askDelete,setTransfer}:Props) {
  const [folded,setFolded]=useState<string[]>([]);
  const order=useSampleOrder(data.samples,busy,onPlace);
  const keyword=query.trim().toLowerCase();
  const groups=useMemo(()=>{
    const byProject=new Map<string,Sample[]>();
    for(const sample of data.samples) {
      const list=byProject.get(sample.project_id);
      if(list) list.push(sample);
      else byProject.set(sample.project_id,[sample]);
    }
    return data.projects.flatMap(project=>{
      const all=byProject.get(project.id) ?? [];
      if(project.name.toLowerCase().includes(keyword)) return [{project,samples:all}];
      const samples=all.filter(row=>[row.name,row.composition].some(value=>value.toLowerCase().includes(keyword)));
      return samples.length?[{project,samples}]:[];
    });
  },[data.projects,data.samples,keyword]);
  function newSample(projectId:string) {editRecord({kind:'sample',id:crypto.randomUUID(),creating:true,name:'',composition:'',projectId});}
  return <ResizableSidebar>
      <div className="sidebar-top">
        <div className="sidebar-label"><h1 className="sidebar-heading">项目 / 样品</h1>
          {selectedId && <button type="button" className="icon-button" disabled={!!rename} aria-label="收起侧栏" title="收起侧栏" onClick={onHide}><SidebarIcon /></button>}
        </div>
        <input type="search" disabled={!!rename} aria-label="搜索项目或样品" placeholder="搜索项目、样品或成分" value={query}
          onChange={event=>{setQuery(event.target.value);setFolded([]);}}/>
      </div>
      {groups.length===0 && <p className="muted sidebar-empty">{keyword?'未找到匹配项':'暂无项目'}</p>}
      {groups.map(({project,samples})=>{
        const open=keyword?!folded.includes(project.id):expanded.includes(project.id);
        function toggle() {
          if(keyword) setFolded(old=>open?[...old,project.id]:old.filter(id=>id!==project.id));
          else setExpanded(old=>open?old.filter(id=>id!==project.id):[...old,project.id]);
        }
        return <div className="project" key={project.id}>
          {rename?.id===project.id?rename.form:<div className="tree-row project-row" {...order.dropZone(project.id)}>
            <button className="project-toggle" aria-keyshortcuts="F2"
              onKeyDown={event=>{if(!busy && event.key==='F2') editRecord({kind:'project',id:project.id,creating:false,name:project.name,composition:''});}} aria-expanded={open} aria-controls={`project-${project.id}`} onClick={toggle}><Chevron open={open}/><span title={project.name}>{project.name}</span></button>
            <Menu label={`项目操作：${project.name}`} disabled={busy} className="tree-menu" items={[
              {label:'新建样品',action:()=>newSample(project.id)},
              {label:'重命名项目',action:()=>editRecord({kind:'project',id:project.id,creating:false,name:project.name,composition:''})},
              {label:'删除项目',danger:true,action:()=>void askDelete({entity:'project',id:project.id,name:project.name})},
            ]}><MoreIcon/></Menu>
          </div>}
          {open && <ul id={`project-${project.id}`} className="sample-list">
            {!samples.length && <li className="sidebar-empty muted" {...order.dropZone(project.id,undefined,'empty')}>暂无样品</li>}
            {samples.map((sample,index)=><li className="tree-row sample-row" key={sample.id}
              data-sample-id={sample.id} data-dragging={order.dragId===sample.id} {...order.dropZone(project.id,sample)}>
              <button className="sample-button" disabled={busy} aria-current={selectedId===sample.id?'true':undefined}
                draggable={!busy} onDragStart={event=>order.start(event,sample)} onDragEnd={order.finish}
                onClick={()=>onSelect(sample.id)}
                onKeyDown={event=>{
                  if(!event.altKey || !['ArrowUp','ArrowDown'].includes(event.key)) return;
                  event.preventDefault();
                  const up=event.key==='ArrowUp';
                  const neighbor=samples[index+(up?-1:1)];
                  if(neighbor) order.move(sample,project.id,neighbor,up?'before':'after');
                }}
                aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown">
                <span className="sample-grip" aria-hidden="true" title="拖动排序，或使用 Alt + ↑ / ↓">
                  <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor">
                    {[3,8,13].map(y=><g key={y}><circle cx="3.5" cy={y} r="1.3"/><circle cx="8.5" cy={y} r="1.3"/></g>)}
                  </svg>
                </span>
                {sample.name}
              </button>
              <Menu label={`样品操作：${sample.name}`} disabled={busy} className="tree-menu" items={[
                {label:'编辑样品',action:()=>editRecord({kind:'sample',id:sample.id,creating:false,name:sample.name,composition:sample.composition,projectId:project.id})},
                {label:'上移样品',disabled:index===0,action:()=>order.move(sample,project.id,samples[index-1],'before')},
                {label:'下移样品',disabled:index===samples.length-1,action:()=>order.move(sample,project.id,samples[index+1],'after')},
                {label:'移动到项目',disabled:data.projects.length<2,action:()=>{setTransfer({sample,mode:'move',id:sample.id});}},
                {label:'复制到项目',action:()=>{setTransfer({sample,mode:'copy',id:crypto.randomUUID()});}},
                {label:'删除样品',danger:true,action:()=>void askDelete({entity:'sample',id:sample.id,name:sample.name})},
              ]}><MoreIcon/></Menu>
            </li>)}
            <li className="sample-end" {...order.dropZone(project.id,undefined,'end')}><button className="text-button add-sample" disabled={busy} onClick={()=>newSample(project.id)}>+ 新建样品</button></li>
          </ul>}
        </div>;
      })}
      <button className="text-button new-project" disabled={busy} onClick={()=>editRecord({kind:'project',id:crypto.randomUUID(),creating:true,name:'',composition:''})}>+ 新建项目</button>
    </ResizableSidebar>;
}
