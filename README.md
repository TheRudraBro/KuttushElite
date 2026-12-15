# Kuttush Elite Shop — The home of football culture

**Live Website:** [https://kuttushelitekits.netlify.app](https://uttushelitekits.netlify.app)

Kuttush Elite Shop is a full-stack football jersey e-commerce web application built with **React, TypeScript, Vite, Tailwind CSS, Zustand, Firebase (Authentication, Firestore, Cloud Functions)**, and deployed on **Netlify**. It supports custom jersey personalization (player prints, custom names/numbers, sleeve options, and patches), real-time pricing, wishlist management, bKash advance order tracking, and a role-based Admin dashboard.

---

## Security Architecture & Vulnerability Mitigations

The application implements a **three-layer defense-in-depth** security model across the **Client Layer** (TypeScript + Zod validation & URL sanitization), **Network/Browser Layer** (Netlify HTTP security headers & CSP), and **Database/Server Layer** (Firebase Auth & Firestore Security Rules).

| Vulnerability | Mitigation Strategy | Key Files |
| :--- | :--- | :--- |
| **SQL & NoSQL Injection** | Uses Firestore parameterized queries instead of raw SQL, enforces strict primitive types (`string`, `number`) via **Zod** schemas on the client, and validates field types (`is string`, `is int`) on the server to prevent NoSQL type confusion. | `src/lib/validation.ts`<br>`firestore.rules` |
| **Stored XSS** | Blocks HTML tags (`<`, `>`), script tags, and inline event handlers (`onerror=`, `onload=`) in checkout names, addresses, and product reviews at both form validation and database write levels. | `src/lib/validation.ts`<br>`firestore.rules` |
| **Reflected XSS & Open Redirect** | Relies on React JSX auto-escaping for query parameters (`/search?q=...`) without `dangerouslySetInnerHTML`, and restricts post-login redirects strictly to internal relative paths via `safeRedirect()`. | `src/pages/Search.tsx`<br>`src/pages/Auth.tsx` |
| **DOM-based XSS** | Sanitizes dynamic image and link URLs to allow only safe `http:`, `https:`, or internal `/` paths while blocking `javascript:`, `data:`, and `vbscript:` protocols, reinforced by Content Security Policy (CSP). | `src/lib/sanitize.ts`<br>`src/components/common/SafeImg.tsx`<br>`netlify.toml` |
| **Clickjacking** | Prevents the site from being embedded inside third-party `<iframe>` elements using `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'`. | `netlify.toml` |
| **Cross-Site Request Forgery (CSRF)** | Avoids ambient cookie-based authentication; uses Firebase **Bearer ID Tokens** stored in IndexedDB and sent explicitly via `Authorization` headers, preventing cross-origin form submissions from forging authenticated requests. | `src/store/auth.ts` |
| **XML External Entity (XXE)** | Uses JSON-only client-server communication with no XML parsers, and restricts media uploads to safe raster image formats (`JPEG`, `PNG`, `WebP`) while blocking `.svg` and `.xml` uploads. | `storage.rules`<br>`src/hooks/useUpload.ts` |
| **Server-Side Request Forgery (SSRF)** | Enforces HTTPS-only outbound requests with a strict hostname allowlist and blocks loopback/private network ranges (`127.0.0.1`, `10.x.x.x`, `192.168.x.x`, `169.254.169.254`). | `functions/src/index.ts` |

---

## Authentication, Access Control & Data Privacy

* **Disposable Email Blocking & Mandatory Verification:** Blocks temporary/fake email domains (`tempmail`, `yopmail`, `mailinator`, etc.) during registration and enforces email link verification before granting session or database access.
* **Two-Factor Authentication (2FA) & Brute-Force Protection:** Supports TOTP authenticator apps with SHA-256 hashed backup recovery codes, failed-attempt login lockouts, and new-device login alerts.
* **IDOR & Privilege Escalation Prevention:** Firestore Security Rules enforce strict document ownership (`request.auth.uid == userId`), prevent customers from modifying `role` or `paymentStatus` fields, and restrict administrative actions to verified admin accounts.
* **HTTP Hardening Headers:** Configures `Strict-Transport-Security (HSTS)`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy` via `netlify.toml`.

---

## Security File Map

* `netlify.toml` — HTTP security headers (`CSP`, `X-Frame-Options`, `HSTS`, `Permissions-Policy`).
* `firestore.rules` — Server-side access control, email verification enforcement, field-level write restrictions, and HTML injection checks.
* `storage.rules` — File size limits and raster-only (`JPEG`/`PNG`/`WebP`) MIME-type restrictions.
* `src/lib/validation.ts` — Zod schemas for checkout, customization, disposable email domain filtering, and markup/script rejection.
* `src/lib/sanitize.ts` & `src/components/common/SafeImg.tsx` — Plain-text sanitization and safe URL protocol filtering.
* `src/lib/security.ts` — TOTP 2FA verification, SHA-256 backup code hashing, brute-force lockout tracking, and device fingerprinting.
* `src/store/auth.ts` & `src/pages/Auth.tsx` — Email verification workflow, token-based auth state, and safe redirect handling.

---


