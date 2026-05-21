package com.example.crudapi.security;

// The currently-authenticated user, attached to Spring's SecurityContext by JwtAuthFilter.
// Inject via `Authentication.getPrincipal()` and cast to this record.
public record AuthPrincipal(Long id, String phone, String role) {}
