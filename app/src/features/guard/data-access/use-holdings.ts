import { useQuery } from '@tanstack/react-query'
import { fetchHoldings } from './api'

export function useHoldings(wallet: string | null) {
  return useQuery({
    queryKey: ['holdings', wallet],
    queryFn: ({ signal }) => fetchHoldings(wallet!, signal),
    enabled: !!wallet,
    staleTime: 60_000,
    retry: 1,
  })
}
