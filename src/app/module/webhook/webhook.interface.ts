export interface WebhookAck {
  received: true;
  ignored?: boolean;
  duplicate?: boolean;
}
