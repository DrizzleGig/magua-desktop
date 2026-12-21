/** Bridge from the Magua UI to the Desktop workspace activation. */
import type { Delivery, WorkshopMessage } from '@magua/workspace-core/tool-transfer'
import { WORKSPACE_MODES, type MaguaWorkspaceMode } from './onboarding/state.ts'

/** Isolation state reported by the Desktop shell for the current launch. */
export interface DesktopWorkspaceIsolationStatus {
  /** True when the four independent workspaces own this launch. */
  readonly isolated: boolean
  readonly copyId?: string
  readonly mode?: string
  readonly switched?: boolean
  readonly tool?: boolean
  readonly selectCopy?: boolean
}

export interface TrialCopy {title:string;chapters:Array<{title:string;revision:number;text:string}>}
export type SnapshotAction = 'list'|'verify'|'save'|'restore'|'open'|'seed'|'export'|'import'|'archive'|'unarchive'|'rename'
export interface SnapshotResult {
  canceled?:boolean
  error?:'exists'|'mode'|'space'|'limit'|'changed'|'invalid'|'busy'|'unavailable'
  active?:string
  rows?:Array<{id:string;at:number;size:number}>
  spaces?:Array<{id:string;createdAt:string;ready:boolean;title:string;archived:boolean}>
  seed?:Array<[string,string]>
}
export interface DesktopWorkspaceBridge {
  snapshot?(action:SnapshotAction,id?:string,title?:string):Promise<SnapshotResult>
  readonly productVersion?: string
  readonly runtimeVersion?: string
  sendWorkshop?(mode:MaguaWorkspaceMode,input:WorkshopMessage & {confirmed:true}):Promise<boolean>
  claimWorkshop?():Promise<Delivery|null>
  selectTrial?():Promise<boolean>
  deliverTrial?(copy:TrialCopy & {confirmed:true}):Promise<boolean>
  claimTrial?():Promise<TrialCopy|null>
  switchMode(mode: string, action?: 'tool'): Promise<boolean>
  /** Ask whether this launch uses independent workspaces instead of the legacy shared path. */
  isolationStatus?(): Promise<DesktopWorkspaceIsolationStatus>
  /** Explicitly create four independent workplaces after the author confirms; restart applies them. */
  enableIsolation?(): Promise<boolean>
}

declare global {
  interface Window {
    /** Present only in the Desktop shell; Web builds keep local mode state. */
    dshDesktopWorkspace?: DesktopWorkspaceBridge
  }
}

/**
 * Ask Desktop to activate the workspace for a mode before the UI commits it.
 * @param mode - product mode selected in onboarding or the sidebar.
 * @param action - open the destination workspace’s built-in tool on arrival.
 * @returns true when Desktop has no bridge or switched successfully.
 */
export async function switchDesktopWorkspace(mode: MaguaWorkspaceMode, action?: 'tool'): Promise<boolean> {
  if (typeof window === 'undefined' || window.dshDesktopWorkspace === undefined) return true
  try {
    return await (action ? window.dshDesktopWorkspace.switchMode(mode, action) : window.dshDesktopWorkspace.switchMode(mode))
  } catch {
    return false
  }
}

/**
 * Resolve a verified desktop partition before routing the first page.
 * @returns The active workspace and whether this window followed a switch.
 */
export async function desktopWorkspaceEntry(): Promise<{ mode: MaguaWorkspaceMode; switched: boolean; tool?: true; selectCopy?:true } | 'unavailable' | null> {
  if (typeof window === 'undefined' || !window.dshDesktopWorkspace?.isolationStatus) return null
  try {
    const status = await window.dshDesktopWorkspace.isolationStatus()
    if (status?.isolated === false) return null
    if (status?.isolated !== true) return 'unavailable'
    if(status.copyId){
      const marker = 'magua.restored.'+status.copyId
      if(localStorage.getItem(marker)!=='ready'){
        const result = await window.dshDesktopWorkspace.snapshot?.('seed',status.copyId)
        if(!result?.seed || result.error) return 'unavailable'
        for(const [key,value] of result.seed){
          const previous=localStorage.getItem(key)
          if(previous===null)localStorage.setItem(key,value)
          else if(previous!==value) return 'unavailable'
        }
        localStorage.setItem(marker,'ready')
      }
      document.documentElement.dataset.recoveryCopy = status.copyId.slice(-4)
    }
    const mode = WORKSPACE_MODES.find(candidate => candidate === status.mode)
    return mode === undefined ? 'unavailable' : { mode, switched: status.switched === true, ...(status.tool && { tool: true as const }), ...(status.selectCopy && { selectCopy: true as const }) }
  } catch {
    return 'unavailable'
  }
}

/**
 * Read whether this Desktop launch has four-workspace isolation enabled.
 * Web builds and older preloads have no status bridge and return null.
 * @returns true/false when Desktop knows, or null when the bridge is absent/unreadable.
 */
export async function readDesktopWorkspaceIsolation(): Promise<boolean | null> {
  if (typeof window === 'undefined') return null
  const bridge = window.dshDesktopWorkspace
  if (bridge === undefined || typeof bridge.isolationStatus !== 'function') return null
  try {
    const status = await bridge.isolationStatus()
    return typeof status?.isolated === 'boolean' ? status.isolated : null
  } catch {
    return null
  }
}

/**
 * Ask Desktop to create the four independent workspaces without moving any
 * legacy data. The new registry takes effect on the next complete restart.
 * @returns true only when Desktop confirms it created the four workspaces.
 */
export async function enableDesktopWorkspaceIsolation(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  const bridge = window.dshDesktopWorkspace
  if (bridge === undefined || typeof bridge.enableIsolation !== 'function') return false
  try {
    return await bridge.enableIsolation() === true
  } catch {
    return false
  }
}
