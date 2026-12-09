import { useQuery } from "@tanstack/react-query";
import { fetchCapabilities } from "../api/capabilities";

export const internalAccessHint = "Доступно только из университетской сети";

export function useInternalAccess() {
  const query = useQuery({
    queryKey: ["capabilities"],
    queryFn: fetchCapabilities,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
  return (
    query.isSuccess && !query.isFetching && query.data.internalAccess === true
  );
}
