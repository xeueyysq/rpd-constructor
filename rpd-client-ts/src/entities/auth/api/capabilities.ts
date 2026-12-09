import { axiosBase } from "@shared/api";

export async function fetchCapabilities() {
  const { data } = await axiosBase.get<{ internalAccess: boolean }>(
    "capabilities"
  );
  return data;
}
