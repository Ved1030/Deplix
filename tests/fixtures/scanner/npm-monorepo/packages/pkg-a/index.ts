import { z } from 'zod';

export const UserSchema = z.object({
  id: z.number(),
  name: z.string(),
  email: z.string().email(),
});

export type User = z.infer<typeof UserSchema>;

export function createUser(name: string, email: string): User {
  return {
    id: Date.now(),
    name,
    email,
  };
}