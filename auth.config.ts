import GitHub from "next-auth/providers/github"
import Google from "next-auth/providers/google"
import type { NextAuthConfig } from "next-auth"

console.log("=== NEXTAUTH CONFIG LOADED ===");
console.log("Google Client ID:", process.env.AUTH_GOOGLE_ID ? "Loaded Successfully" : "MISSING");
console.log("Google Client Secret:", process.env.AUTH_GOOGLE_SECRET ? "Loaded Successfully" : "MISSING");
console.log("================================");

export default{
    providers:[
        GitHub({
            clientId:process.env.AUTH_GITHUB_ID,
            clientSecret:process.env.AUTH_GITHUB_SECRET
        }),
        Google({
            clientId:process.env.AUTH_GOOGLE_ID,
            clientSecret:process.env.AUTH_GOOGLE_SECRET,
        })
    ]
} satisfies NextAuthConfig