import { loadChat } from './chats'
import { attachedDir, filesDir } from './files'
import { editCells, type CellChange, type CellEdit } from './office'
import { sourceOf, workbookOf } from './tools'

// For the approval card: what an edit of an Excel file would change, with the values as they are now.
export async function previewCells(chatId: string, path: string, cells: CellEdit[]): Promise<{ changes: CellChange[]; notes: string[] }> {
  const { folder } = loadChat(chatId)
  const { changes, notes } = await editCells(await workbookOf(await sourceOf(folder ?? filesDir(chatId), path, attachedDir(chatId), !folder)), cells)
  return { changes, notes }
}
