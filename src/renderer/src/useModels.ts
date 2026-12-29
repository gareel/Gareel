import { useEffect, useState } from 'react'
import { call } from './api'
import type { Model } from './shortlist'

// Each provider's models as last reported, so a list opens with them while it asks again.
export const knownModels = new Map<string, Model[]>()
export async function askModels(id: string): Promise<Model[]> {
  const models = await call<Model[]>('/models', { id })
  knownModels.set(id, models)
  return models
}

// A provider's models, asked from it each time they come into view or "again" changes, and what to say when there are none.
export function useModels(id: string, again = 0): { models: Model[]; note: string } {
  const [models, setModels] = useState(knownModels.get(id) ?? [])
  const [note, setNote] = useState(models.length ? '' : 'Loading models...')
  useEffect(() => {
    askModels(id)
      .then((list) => {
        setModels(list)
        setNote(list.length ? '' : 'The provider returned no models.')
      })
      .catch((caught) => setNote(caught instanceof Error ? caught.message : String(caught)))
  }, [id, again])
  return { models, note }
}
