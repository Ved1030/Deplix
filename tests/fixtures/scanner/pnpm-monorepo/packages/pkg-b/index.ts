import axios from 'axios';

export interface ApiResponse<T> {
  data: T;
  status: number;
  statusText: string;
}

export async function fetchData<T>(url: string): Promise<ApiResponse<T>> {
  const response = await axios.get<T>(url);
  return {
    data: response.data,
    status: response.status,
    statusText: response.statusText,
  };
}