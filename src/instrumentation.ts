// Next.js instrumentation — starts the NEXUS scanner on server boot (Node runtime only)

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // dynamic import to avoid bundling into edge
    const { startScanner } = await import('@/lib/nexus/scanner')
    startScanner()
  }
}
