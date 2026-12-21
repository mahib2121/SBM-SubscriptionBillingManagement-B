import { z } from "zod"

const email = z
    .string({ error: "Email is required" })
    .trim()
    .toLowerCase()
    .pipe(z.email({ error: "Invalid email address" }))

const password = z
    .string({ error: "Password is required" })
    .min(8, { error: "Password must be at least 8 characters" })
    .max(72, { error: "Password must be at most 72 characters" }) // bcrypt only uses the first 72 bytes

const register = z.object({
    name: z.string({ error: "Name is required" }).trim().min(1, { error: "Name is required" }).max(100),
    email,
    password,
    phone: z.string().trim().min(5).max(20).optional(),
})

const login = z.object({
    email,
    password: z.string({ error: "Password is required" }).min(1, { error: "Password is required" }),
})

const refreshToken = z.object({
    refreshToken: z.string().min(1).optional(),
})

export type TRegisterPayload = z.infer<typeof register>
export type TLoginPayload = z.infer<typeof login>

export const AuthValidation = {
    register,
    login,
    refreshToken,
}
