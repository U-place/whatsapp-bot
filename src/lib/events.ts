import { EventEmitter } from "node:events";

// ─── Event Types ─────────────────────────────────────────────────────────────

export type BotEvent =
  | {
      type: "new_message";
      data: {
        conversationId: string;
        phone: string;
        role: "user" | "assistant";
        content: string;
        timestamp: string;
      };
    }
  | {
      type: "new_conversation";
      data: {
        conversationId: string;
        phone: string;
        customerName?: string;
      };
    }
  | {
      type: "handoff_requested";
      data: {
        conversationId: string;
        phone: string;
        reason: string;
      };
    }
  | {
      type: "conversation_updated";
      data: {
        conversationId: string;
        status: string;
        assignedTo?: string;
      };
    }
  | {
      type: "bot_error";
      data: {
        message: string;
        context?: string;
        timestamp: string;
      };
    }
  | {
      type: "bot_status";
      data: {
        connected: boolean;
        timestamp: string;
      };
    };

// ─── Singleton Event Bus ─────────────────────────────────────────────────────

class BotEventBus extends EventEmitter {
  publish(event: BotEvent): void {
    this.emit("bot_event", event);
  }

  subscribe(listener: (event: BotEvent) => void): void {
    this.on("bot_event", listener);
  }

  unsubscribe(listener: (event: BotEvent) => void): void {
    this.off("bot_event", listener);
  }
}

export const botEvents = new BotEventBus();
export type { BotEventBus };
