package com.example.crudapi.security;

import com.example.crudapi.security.JwtService.Claims;
import com.example.crudapi.security.JwtService.InvalidTokenException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;

@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(JwtAuthFilter.class);

    private final JwtService jwtService;

    public JwtAuthFilter(JwtService jwtService) {
        this.jwtService = jwtService;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String header = req.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) {
            String token = header.substring(7).trim();
            try {
                Claims claims = jwtService.parse(token);
                String role = claims.getRole();
                List<SimpleGrantedAuthority> auths = role == null
                        ? List.of()
                        : List.of(new SimpleGrantedAuthority("ROLE_" + role));

                AuthPrincipal principal = new AuthPrincipal(
                        claims.getUserId(),
                        claims.getPhone(),
                        role
                );
                UsernamePasswordAuthenticationToken auth =
                        new UsernamePasswordAuthenticationToken(principal, token, auths);
                auth.setDetails(new WebAuthenticationDetailsSource().buildDetails(req));
                SecurityContextHolder.getContext().setAuthentication(auth);
            } catch (InvalidTokenException e) {
                log.info("Rejected JWT from {}: {} (prefix={}...)",
                        req.getRemoteAddr(), e.getMessage(), safePrefix(token));
            } catch (RuntimeException e) {
                log.warn("Unexpected error parsing JWT from {} (prefix={}...): {}",
                        req.getRemoteAddr(), safePrefix(token), e.toString());
            }
        }
        chain.doFilter(req, res);
    }

    // Return at most the first 8 chars of the token for log correlation.
    // Never log the full token — anyone who reads the logs could impersonate.
    private static String safePrefix(String token) {
        if (token == null || token.isEmpty()) return "(empty)";
        return token.length() <= 8 ? token : token.substring(0, 8);
    }
}
