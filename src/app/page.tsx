'use client'

// NEXUS EXPLOSION RADAR — single-page application entry

import { useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NexusApp } from '@/components/nexus/app-shell'
import { useNexus } from '@/components/nexus/store'

function ThemeAndDirSync() {
  const { theme, lang } = useNexus()
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
    root.setAttribute('dir', lang === 'fa' ? 'rtl' : 'ltr')
    root.setAttribute('lang', lang)
  }, [theme, lang])
  return null
}

export default function Home() {
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  }))

  return (
    <QueryClientProvider client={client}>
      <ThemeAndDirSync />
      <NexusApp />
    </QueryClientProvider>
  )
}
