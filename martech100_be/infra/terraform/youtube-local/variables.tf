variable "project_id" {
  description = "ID cua Google Cloud project dang chua OAuth Web client YouTube."
  type        = string

  validation {
    condition     = length(trimspace(var.project_id)) > 0
    error_message = "Hay dien project_id cua Google Cloud project hien co."
  }
}

variable "frontend_port" {
  description = "Cong FE dang chay tren localhost; chi dung cho output/kiem tra, khong tao tai nguyen Cloud."
  type        = number
  default     = 3030

  validation {
    condition     = var.frontend_port >= 1 && var.frontend_port <= 65535
    error_message = "frontend_port phai trong khoang 1..65535."
  }
}
