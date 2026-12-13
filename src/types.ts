export type TaskStatus = 'todo' | 'doing' | 'done';
interface TimedRecord { id: string; created_at: string; updated_at: string }
export interface Task extends TimedRecord { title: string; description: string; status: TaskStatus; sort_order: number }
export interface Project extends TimedRecord { name: string }
export interface Sample extends TimedRecord { project_id: string; name: string; composition: string }
export interface Stage extends TimedRecord { sample_id: string; parent_stage_id?: string | null; branch_name?: string; title: string; stage_date: string | null; description: string; sort_order: number }
export interface StageParameter { id: string; stage_id: string; name: string; value: string; unit: string; sort_order: number }
export interface Experiment extends TimedRecord { title: string; record_date: string; record_time: string; category: string; description: string }
export interface Snapshot { tasks: Task[]; projects: Project[]; samples: Sample[]; stages: Stage[]; stage_parameters: StageParameter[]; experiments: Experiment[] }
export type Entity = 'task' | 'project' | 'sample' | 'stage' | 'stage_parameter' | 'experiment';
export type WriteRecord =
  | ({ entity: 'task' } & Pick<Task, 'title' | 'description' | 'status' | 'sort_order'>)
  | ({ entity: 'project' } & Pick<Project, 'name'>)
  | ({ entity: 'sample' } & Pick<Sample, 'project_id' | 'name' | 'composition'>)
  | ({ entity: 'stage'; sort_order?:number } & Omit<Stage, keyof TimedRecord | 'sort_order'>)
  | ({ entity: 'stage_parameter' } & Omit<StageParameter, 'id'>)
  | ({ entity: 'experiment' } & Pick<Experiment, 'title' | 'record_date' | 'record_time' | 'category' | 'description'>);
export type StagePosition =
  | {kind:'root'}
  | {kind:'edge';parent_id:string|null;child_id:string|null}
  | {kind:'peer';anchor_id:string;before:boolean};
export type Mutation =
  | {operation:'place_stage';id:string;sample_id:string;position:StagePosition}
  | { operation: 'place_sample'; sample_id: string; from_project_id: string; project_id: string; before_id: string | null }
  | { operation: 'move_sample'; sample_id: string; project_id: string }
  | { operation: 'copy_sample'; id: string; sample_id: string; project_id: string }
  | { operation: 'create'; id?: string; record: WriteRecord }
  | { operation: 'update'; id: string; record: WriteRecord }
  | { operation: 'delete'; entity: Entity; id: string; confirmed: boolean };
