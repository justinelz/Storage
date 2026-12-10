# Tailscale mit fester serve-Konfiguration: https://regal.<tailnet>.ts.net → Regal-App
# (eigenes Image, weil Portainer bei Git-Stacks relative Bind-Mounts nicht zuverlässig findet)
FROM tailscale/tailscale:stable
COPY serve.json /config/serve.json
