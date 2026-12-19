# File backend: secrets survive a restart. The server starts sealed and is
# unsealed by the unsealer sidecar using a root-only key file on the host.
storage "file" {
  path = "/vault/file"
}

listener "tcp" {
  address       = "0.0.0.0:8200"
  cluster_address = "0.0.0.0:8201"
  tls_disable   = true
}

api_addr = "http://vault:8200"
cluster_addr = "http://vault:8201"
disable_mlock = true
ui = false
