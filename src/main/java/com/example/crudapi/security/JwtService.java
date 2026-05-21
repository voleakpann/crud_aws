package com.example.crudapi.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

// HMAC-SHA256 signed token (compact JWT-compatible format):
//   base64url(header) "." base64url(payload) "." base64url(HMAC-SHA256(header.payload, secret))
// Implemented with only JDK + Jackson (already on classpath) because the
// corporate Maven mirror does not have jjwt artifacts available.
@Service
public class JwtService {

    private static final Base64.Encoder B64URL = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64URL_DEC = Base64.getUrlDecoder();
    private static final String HEADER_JSON = "{\"alg\":\"HS256\",\"typ\":\"JWT\"}";
    private static final String HEADER_B64 = base64Url(HEADER_JSON.getBytes(StandardCharsets.UTF_8));

    private final ObjectMapper mapper = new ObjectMapper();

    @Value("${security.jwt.secret}")
    private String secret;

    @Value("${security.jwt.ttl-hours:24}")
    private long ttlHours;

    private byte[] keyBytes;

    @PostConstruct
    void init() {
        byte[] bytes = secret.getBytes(StandardCharsets.UTF_8);
        if (bytes.length < 32) {
            throw new IllegalStateException(
                "security.jwt.secret must be at least 32 bytes (256 bits) for HS256");
        }
        this.keyBytes = bytes;
    }

    public String issue(Long userId, String phone, String role) {
        Instant now = Instant.now();
        Map<String, Object> claims = new LinkedHashMap<>();
        claims.put("sub", String.valueOf(userId));
        claims.put("phone", phone);
        claims.put("role", role);
        claims.put("iat", now.getEpochSecond());
        claims.put("exp", now.plus(ttlHours, ChronoUnit.HOURS).getEpochSecond());

        String payloadJson;
        try {
            payloadJson = mapper.writeValueAsString(claims);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to serialize JWT payload", e);
        }
        String payloadB64 = base64Url(payloadJson.getBytes(StandardCharsets.UTF_8));
        String signingInput = HEADER_B64 + "." + payloadB64;
        String sigB64 = base64Url(hmacSha256(signingInput.getBytes(StandardCharsets.UTF_8)));
        return signingInput + "." + sigB64;
    }

    public Claims parse(String token) {
        String[] parts = token.split("\\.");
        if (parts.length != 3) throw new InvalidTokenException("Malformed token");
        String signingInput = parts[0] + "." + parts[1];
        byte[] expected = hmacSha256(signingInput.getBytes(StandardCharsets.UTF_8));
        byte[] provided;
        try {
            provided = B64URL_DEC.decode(parts[2]);
        } catch (IllegalArgumentException e) {
            throw new InvalidTokenException("Bad signature encoding");
        }
        if (!constantTimeEquals(expected, provided)) {
            throw new InvalidTokenException("Bad signature");
        }
        Map<String, Object> body;
        try {
            byte[] payloadBytes = B64URL_DEC.decode(parts[1]);
            //noinspection unchecked
            body = mapper.readValue(payloadBytes, Map.class);
        } catch (Exception e) {
            throw new InvalidTokenException("Bad payload");
        }
        long exp = ((Number) body.getOrDefault("exp", 0L)).longValue();
        if (Instant.now().getEpochSecond() >= exp) {
            throw new InvalidTokenException("Expired");
        }
        return new Claims(body);
    }

    private byte[] hmacSha256(byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(keyBytes, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (Exception e) {
            throw new IllegalStateException("HMAC-SHA256 failed", e);
        }
    }

    private static String base64Url(byte[] bytes) {
        return B64URL.encodeToString(bytes);
    }

    private static boolean constantTimeEquals(byte[] a, byte[] b) {
        if (a.length != b.length) return false;
        int diff = 0;
        for (int i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
        return diff == 0;
    }

    public static class Claims {
        private final Map<String, Object> body;
        public Claims(Map<String, Object> body) { this.body = body; }
        public Long getUserId() { return Long.valueOf((String) body.get("sub")); }
        public String getPhone() { return (String) body.get("phone"); }
        public String getRole() { return (String) body.get("role"); }
    }

    public static class InvalidTokenException extends RuntimeException {
        public InvalidTokenException(String msg) { super(msg); }
    }
}
