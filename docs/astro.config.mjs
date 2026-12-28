// @ts-check
import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'

// https://starlight.astro.build/reference/configuration/
export default defineConfig({
  integrations: [
    starlight({
      title: 'Gareel',
      favicon: '/favicon.ico',
      description: 'A lightweight, open desktop AI agent. Bring your own key.',
      sidebar: [
        { label: 'Start', items: [{ label: 'Getting started', slug: 'getting-started' }] },
        { label: 'Guides', items: [{ autogenerate: { directory: 'guides' } }] }
      ]
    })
  ]
})
