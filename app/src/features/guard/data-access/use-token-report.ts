import { useQuery } from '@tanstack/react-query'
import { fetchReport } from './api'

export function useTokenReport(address: string | null) {
  return useQuery({
    queryKey: ['token-report', address],
    queryFn: ({ signal }) => fetchReport(address!, signal),
    enabled: !!address,
    staleTime: 30_000,
    retry: 1,
  })
}
