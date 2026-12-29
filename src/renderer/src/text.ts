export const errorOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))
// The last part of a path.
export const folderName = (folder: string): string => folder.split(/[\\/]/).filter(Boolean).pop() ?? folder
