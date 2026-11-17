provider "google" {
  project = var.project_id
}

locals {
  youtube_services = toset([
    "youtube.googleapis.com",
    "youtubeanalytics.googleapis.com",
  ])
}

resource "google_project_service" "youtube" {
  for_each = local.youtube_services

  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}
