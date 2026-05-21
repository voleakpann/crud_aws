package com.example.crudapi.dto;

public class MeResponse {
    private Long id;
    private String phone;
    private String role;

    public MeResponse() {}

    public MeResponse(Long id, String phone, String role) {
        this.id = id;
        this.phone = phone;
        this.role = role;
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getPhone() { return phone; }
    public void setPhone(String phone) { this.phone = phone; }

    public String getRole() { return role; }
    public void setRole(String role) { this.role = role; }
}
