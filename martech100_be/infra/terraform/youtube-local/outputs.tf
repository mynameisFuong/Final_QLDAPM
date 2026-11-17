output "enabled_services" {
  description = "Cac Google APIs duoc Terraform quan ly."
  value       = sort([for service in google_project_service.youtube : service.service])
}

output "local_google_redirect_uri" {
  description = "Dang ky gia tri nay tai Authorized redirect URIs cua OAuth Web client."
  value       = "http://localhost:4000/api/v1/youtube/oauth/callback"
}

output "local_youtube_result_redirect_uri" {
  description = "Dien gia tri nay vao backend .env de quay ve frontend local."
  value       = "http://localhost:${var.frontend_port}/workspace/youtube"
}
