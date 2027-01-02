export const errorOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
// The last part of a path.
export const folderName = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).pop() ?? folder
// What the chat calls each tool.
export const toolLabels: Record<string, string> = {
  read: 'Read',
  list: 'List',
  grep: 'Search',
  write: 'Write',
  edit: 'Edit',
  edit_cells: 'Edit cells',
  write_document: 'Document',
  run_python: 'Python',
  run_command: 'Command',
  propose_plan: 'Plan',
  process_output: 'Read output',
  stop_process: 'Stop process',
  skill: 'Skill',
  save_skill: 'Save skill',
  remember: 'Memory',
  search_chats: 'Search chats',
  find_connector_action: 'Look up action',
  use_connector_action: 'Connector',
  web_fetch: 'Read page',
  web_search: 'Web search',
  browser_open: 'Open page',
  browser_snapshot: 'Read browser',
  browser_screenshot: 'Look at page',
  browser_click: 'Click',
  browser_type: 'Type',
  browser_press: 'Press',
  browser_scroll: 'Scroll'
}
