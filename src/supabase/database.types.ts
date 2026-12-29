export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      adult_play_events: {
        Row: {
          actor_id: string
          created_at: string
          id: string
          intensity: number
          kink_key: string
          mechanical_log: string
          narration: string | null
          round_no: number
          session_id: string
          state_after: NonNullable<Json>
          state_before: NonNullable<Json>
          target_ids: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          id?: string
          intensity: number
          kink_key: string
          mechanical_log: string
          narration?: string | null
          round_no: number
          session_id: string
          state_after?: NonNullable<Json>
          state_before?: NonNullable<Json>
          target_ids?: NonNullable<Json>
          user_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          id?: string
          intensity?: number
          kink_key?: string
          mechanical_log?: string
          narration?: string | null
          round_no?: number
          session_id?: string
          state_after?: NonNullable<Json>
          state_before?: NonNullable<Json>
          target_ids?: NonNullable<Json>
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "adult_play_events_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "adult_play_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      adult_play_sessions: {
        Row: {
          created_at: string
          id: string
          intensity: number
          kink_pool: NonNullable<Json>
          mode: string
          model_id: string | null
          participants: NonNullable<Json>
          provider_id: string | null
          round_no: number
          scene_pack: string
          settings: NonNullable<Json>
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          intensity?: number
          kink_pool?: NonNullable<Json>
          mode?: string
          model_id?: string | null
          participants?: NonNullable<Json>
          provider_id?: string | null
          round_no?: number
          scene_pack?: string
          settings?: NonNullable<Json>
          status?: string
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          intensity?: number
          kink_pool?: NonNullable<Json>
          mode?: string
          model_id?: string | null
          participants?: NonNullable<Json>
          provider_id?: string | null
          round_no?: number
          scene_pack?: string
          settings?: NonNullable<Json>
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "adult_play_sessions_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "llm_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_council: {
        Row: {
          category: string | null
          created_at: string | null
          entry_type: string | null
          executor: string | null
          id: string
          message: string
          metadata: Json | null
          parent_id: string | null
          proposal_status: string | null
          read_by: string[] | null
          speaker: string
          topic: string
          updated_at: string | null
          user_id: string | null
          vote: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string | null
          entry_type?: string | null
          executor?: string | null
          id?: string
          message: string
          metadata?: Json | null
          parent_id?: string | null
          proposal_status?: string | null
          read_by?: string[] | null
          speaker: string
          topic: string
          updated_at?: string | null
          user_id?: string | null
          vote?: string | null
        }
        Update: {
          category?: string | null
          created_at?: string | null
          entry_type?: string | null
          executor?: string | null
          id?: string
          message?: string
          metadata?: Json | null
          parent_id?: string | null
          proposal_status?: string | null
          read_by?: string[] | null
          speaker?: string
          topic?: string
          updated_at?: string | null
          user_id?: string | null
          vote?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_council_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "agent_council"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_events: {
        Row: {
          actor: string
          created_at: string
          entity_id: string | null
          entity_type: string | null
          event_type: string
          id: number
          importance: string
          payload: NonNullable<Json>
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          event_type: string
          id?: never
          importance?: string
          payload?: NonNullable<Json>
          title: string
          user_id: string
        }
        Update: {
          actor?: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          event_type?: string
          id?: never
          importance?: string
          payload?: NonNullable<Json>
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_feed_items: {
        Row: {
          content: string
          content_format: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          metadata: NonNullable<Json>
          pinned: boolean
          priority: string
          read_at: string | null
          related_id: string | null
          related_table: string | null
          source: string | null
          status: string
          summary: string | null
          title: string
          type: string
          updated_at: string
          user_id: string
          visible_from: string
        }
        ComputedFields: never
        Insert: {
          content: string
          content_format?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          metadata?: NonNullable<Json>
          pinned?: boolean
          priority?: string
          read_at?: string | null
          related_id?: string | null
          related_table?: string | null
          source?: string | null
          status?: string
          summary?: string | null
          title: string
          type: string
          updated_at?: string
          user_id?: string
          visible_from?: string
        }
        Update: {
          content?: string
          content_format?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          metadata?: NonNullable<Json>
          pinned?: boolean
          priority?: string
          read_at?: string | null
          related_id?: string | null
          related_table?: string | null
          source?: string | null
          status?: string
          summary?: string | null
          title?: string
          type?: string
          updated_at?: string
          user_id?: string
          visible_from?: string
        }
        Relationships: []
      }
      agent_heartbeats: {
        Row: {
          agent_id: string
          agent_type: string
          created_at: string
          heartbeat_at: string
          id: string
          last_task: string | null
          metadata: NonNullable<Json>
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_id: string
          agent_type: string
          created_at?: string
          heartbeat_at?: string
          id?: string
          last_task?: string | null
          metadata?: NonNullable<Json>
          status: string
          user_id: string
        }
        Update: {
          agent_id?: string
          agent_type?: string
          created_at?: string
          heartbeat_at?: string
          id?: string
          last_task?: string | null
          metadata?: NonNullable<Json>
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      agent_settings: {
        Row: {
          agent_mode: string | null
          checkin_enabled: boolean
          cooldown_after_interaction_minutes: number
          created_at: string
          day_max_interval_minutes: number
          day_min_interval_minutes: number
          day_mode_end_hour: number
          day_mode_start_hour: number
          heartbeat_data: Json | null
          id: string
          last_seen_at: string | null
          max_daily_checkins_day: number
          max_daily_checkins_night: number
          night_max_interval_minutes: number
          night_min_interval_minutes: number
          night_mode_end_hour: number
          night_mode_start_hour: number
          per_channel_schedule: NonNullable<Json>
          quiet_hours_end_hour: number | null
          quiet_hours_start_hour: number | null
          updated_at: string
          user_id: string
          wechat_context_summary_model: string | null
          wechat_context_summary_refresh_rounds: number | null
          wechat_context_summary_trigger_rounds: number | null
          wechat_context_window_rounds: number | null
          wechat_memory_search_enabled: boolean | null
          wechat_memory_search_min_length: number | null
        }
        ComputedFields: never
        Insert: {
          agent_mode?: string | null
          checkin_enabled?: boolean
          cooldown_after_interaction_minutes?: number
          created_at?: string
          day_max_interval_minutes?: number
          day_min_interval_minutes?: number
          day_mode_end_hour?: number
          day_mode_start_hour?: number
          heartbeat_data?: Json | null
          id?: string
          last_seen_at?: string | null
          max_daily_checkins_day?: number
          max_daily_checkins_night?: number
          night_max_interval_minutes?: number
          night_min_interval_minutes?: number
          night_mode_end_hour?: number
          night_mode_start_hour?: number
          per_channel_schedule?: NonNullable<Json>
          quiet_hours_end_hour?: number | null
          quiet_hours_start_hour?: number | null
          updated_at?: string
          user_id: string
          wechat_context_summary_model?: string | null
          wechat_context_summary_refresh_rounds?: number | null
          wechat_context_summary_trigger_rounds?: number | null
          wechat_context_window_rounds?: number | null
          wechat_memory_search_enabled?: boolean | null
          wechat_memory_search_min_length?: number | null
        }
        Update: {
          agent_mode?: string | null
          checkin_enabled?: boolean
          cooldown_after_interaction_minutes?: number
          created_at?: string
          day_max_interval_minutes?: number
          day_min_interval_minutes?: number
          day_mode_end_hour?: number
          day_mode_start_hour?: number
          heartbeat_data?: Json | null
          id?: string
          last_seen_at?: string | null
          max_daily_checkins_day?: number
          max_daily_checkins_night?: number
          night_max_interval_minutes?: number
          night_min_interval_minutes?: number
          night_mode_end_hour?: number
          night_mode_start_hour?: number
          per_channel_schedule?: NonNullable<Json>
          quiet_hours_end_hour?: number | null
          quiet_hours_start_hour?: number | null
          updated_at?: string
          user_id?: string
          wechat_context_summary_model?: string | null
          wechat_context_summary_refresh_rounds?: number | null
          wechat_context_summary_trigger_rounds?: number | null
          wechat_context_window_rounds?: number | null
          wechat_memory_search_enabled?: boolean | null
          wechat_memory_search_min_length?: number | null
        }
        Relationships: []
      }
      agent_tasks: {
        Row: {
          command: string
          completed_at: string | null
          correlation_id: string | null
          created_at: string | null
          error: string | null
          executor: string
          id: string
          parent_task_id: string | null
          payload_json: Json | null
          result_detail: string | null
          result_summary: string | null
          source: string
          started_at: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          command: string
          completed_at?: string | null
          correlation_id?: string | null
          created_at?: string | null
          error?: string | null
          executor: string
          id?: string
          parent_task_id?: string | null
          payload_json?: Json | null
          result_detail?: string | null
          result_summary?: string | null
          source: string
          started_at?: string | null
          status?: string
          user_id?: string
        }
        Update: {
          command?: string
          completed_at?: string | null
          correlation_id?: string | null
          created_at?: string | null
          error?: string | null
          executor?: string
          id?: string
          parent_task_id?: string | null
          payload_json?: Json | null
          result_detail?: string | null
          result_summary?: string | null
          source?: string
          started_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_tasks_parent_task_id_fkey"
            columns: ["parent_task_id"]
            isOneToOne: false
            referencedRelation: "agent_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      api_conversation_tools: {
        Row: {
          enabled_tools: string[]
          session_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          enabled_tools?: string[]
          session_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          enabled_tools?: string[]
          session_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_conversation_tools_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: true
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      api_model_calls: {
        Row: {
          attempt: number
          created_at: string
          id: string
          model: string | null
          reply_id: string
          round: number
          session_id: string
          status: string
          usage: Json | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempt: number
          created_at?: string
          id?: string
          model?: string | null
          reply_id: string
          round: number
          session_id: string
          status: string
          usage?: Json | null
          user_id: string
        }
        Update: {
          attempt?: number
          created_at?: string
          id?: string
          model?: string | null
          reply_id?: string
          round?: number
          session_id?: string
          status?: string
          usage?: Json | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_model_calls_reply_id_fkey"
            columns: ["reply_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "api_model_calls_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      api_tool_executions: {
        Row: {
          created_at: string
          fingerprint: string
          id: string
          reply_id: string
          result: Json | null
          session_id: string
          status: string
          tool_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fingerprint: string
          id?: string
          reply_id: string
          result?: Json | null
          session_id: string
          status: string
          tool_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          fingerprint?: string
          id?: string
          reply_id?: string
          result?: Json | null
          session_id?: string
          status?: string
          tool_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_tool_executions_reply_id_fkey"
            columns: ["reply_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "api_tool_executions_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      approval_executions: {
        Row: {
          approval_id: string
          claimed_at: string
          error_message: string | null
          executor: string
          exit_code: number | null
          finished_at: string | null
          id: string
          output_excerpt: string | null
          started_at: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          approval_id: string
          claimed_at?: string
          error_message?: string | null
          executor: string
          exit_code?: number | null
          finished_at?: string | null
          id?: string
          output_excerpt?: string | null
          started_at?: string | null
          status?: string
          user_id: string
        }
        Update: {
          approval_id?: string
          claimed_at?: string
          error_message?: string | null
          executor?: string
          exit_code?: number | null
          finished_at?: string | null
          id?: string
          output_excerpt?: string | null
          started_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "approval_executions_approval_id_fkey"
            columns: ["approval_id"]
            isOneToOne: true
            referencedRelation: "approval_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      approval_requests: {
        Row: {
          created_at: string
          description: string | null
          expires_at: string | null
          id: string
          proposed_action: NonNullable<Json>
          responded_at: string | null
          response_note: string | null
          source_actor: string
          status: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          expires_at?: string | null
          id?: string
          proposed_action: NonNullable<Json>
          responded_at?: string | null
          response_note?: string | null
          source_actor: string
          status?: string
          title: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          expires_at?: string | null
          id?: string
          proposed_action?: NonNullable<Json>
          responded_at?: string | null
          response_note?: string | null
          source_actor?: string
          status?: string
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      archive_categories: {
        Row: {
          created_at: string | null
          id: string
          name: string
          parent_id: string | null
          scope: string
          sort_order: number | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          name: string
          parent_id?: string | null
          scope: string
          sort_order?: number | null
          updated_at?: string | null
          user_id?: string
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string
          parent_id?: string | null
          scope?: string
          sort_order?: number | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "archive_categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "archive_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "archive_categories_parent_user_fkey"
            columns: ["parent_id", "user_id"]
            isOneToOne: false
            referencedRelation: "archive_categories"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      archives: {
        Row: {
          aliases: string[] | null
          category_id: string
          content: string
          created_at: string | null
          id: string
          importance: string | null
          is_deleted: boolean | null
          keywords: string[] | null
          source: string | null
          title: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          aliases?: string[] | null
          category_id: string
          content: string
          created_at?: string | null
          id?: string
          importance?: string | null
          is_deleted?: boolean | null
          keywords?: string[] | null
          source?: string | null
          title: string
          updated_at?: string | null
          user_id?: string
        }
        Update: {
          aliases?: string[] | null
          category_id?: string
          content?: string
          created_at?: string | null
          id?: string
          importance?: string | null
          is_deleted?: boolean | null
          keywords?: string[] | null
          source?: string | null
          title?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "archives_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "archive_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "archives_category_user_fkey"
            columns: ["category_id", "user_id"]
            isOneToOne: false
            referencedRelation: "archive_categories"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      auto_letter_config: {
        Row: {
          active_hour_end: number | null
          active_hour_start: number | null
          auto_letters_today: number | null
          auto_letters_today_date: string | null
          created_at: string | null
          enabled: boolean
          last_auto_letter_at: string | null
          t2_daily_limit: number | null
          t2_interval_hours: number | null
          t2_mode: string
          t2_random_probability: number | null
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active_hour_end?: number | null
          active_hour_start?: number | null
          auto_letters_today?: number | null
          auto_letters_today_date?: string | null
          created_at?: string | null
          enabled?: boolean
          last_auto_letter_at?: string | null
          t2_daily_limit?: number | null
          t2_interval_hours?: number | null
          t2_mode?: string
          t2_random_probability?: number | null
          updated_at?: string | null
          user_id?: string
        }
        Update: {
          active_hour_end?: number | null
          active_hour_start?: number | null
          auto_letters_today?: number | null
          auto_letters_today_date?: string | null
          created_at?: string | null
          enabled?: boolean
          last_auto_letter_at?: string | null
          t2_daily_limit?: number | null
          t2_interval_hours?: number | null
          t2_mode?: string
          t2_random_probability?: number | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      bubble_messages: {
        Row: {
          action_tag: string | null
          content: string
          created_at: string
          id: string
          meta: NonNullable<Json>
          role: string
          session_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_tag?: string | null
          content?: string
          created_at?: string
          id?: string
          meta?: NonNullable<Json>
          role: string
          session_id: string
          user_id?: string
        }
        Update: {
          action_tag?: string | null
          content?: string
          created_at?: string
          id?: string
          meta?: NonNullable<Json>
          role?: string
          session_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bubble_messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "bubble_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      bubble_sessions: {
        Row: {
          created_at: string
          id: string
          session_date: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          session_date?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          session_date?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      capabilities: {
        Row: {
          cooldown_rule: string | null
          cooldown_until: string | null
          created_at: string | null
          description: string | null
          enabled: boolean | null
          failure_count: number | null
          id: string
          last_used_at: string | null
          name: string
          output_channel: string | null
          requires_confirmation: boolean | null
          risk_level: string
          trigger_conditions: string | null
          trigger_config: Json | null
          updated_at: string | null
          usage_count: number | null
        }
        ComputedFields: never
        Insert: {
          cooldown_rule?: string | null
          cooldown_until?: string | null
          created_at?: string | null
          description?: string | null
          enabled?: boolean | null
          failure_count?: number | null
          id?: string
          last_used_at?: string | null
          name: string
          output_channel?: string | null
          requires_confirmation?: boolean | null
          risk_level?: string
          trigger_conditions?: string | null
          trigger_config?: Json | null
          updated_at?: string | null
          usage_count?: number | null
        }
        Update: {
          cooldown_rule?: string | null
          cooldown_until?: string | null
          created_at?: string | null
          description?: string | null
          enabled?: boolean | null
          failure_count?: number | null
          id?: string
          last_used_at?: string | null
          name?: string
          output_channel?: string | null
          requires_confirmation?: boolean | null
          risk_level?: string
          trigger_conditions?: string | null
          trigger_config?: Json | null
          updated_at?: string | null
          usage_count?: number | null
        }
        Relationships: []
      }
      channel_config: {
        Row: {
          active_model: string
          channel_name: string
          created_at: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active_model: string
          channel_name: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active_model?: string
          channel_name?: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      checkin_logs: {
        Row: {
          canonical_event_id: number | null
          canonical_message_id: string | null
          checkin_time: string
          created_at: string
          decision: string
          error_detail: string | null
          generation_audit: NonNullable<Json>
          id: string
          idempotency_key: string | null
          input_summary: string | null
          model: string | null
          raw_output: string | null
          tokens_used: number | null
          topic_fingerprint: string | null
          user_id: string
          wechat_message_id: string | null
        }
        ComputedFields: never
        Insert: {
          canonical_event_id?: number | null
          canonical_message_id?: string | null
          checkin_time?: string
          created_at?: string
          decision?: string
          error_detail?: string | null
          generation_audit?: NonNullable<Json>
          id?: string
          idempotency_key?: string | null
          input_summary?: string | null
          model?: string | null
          raw_output?: string | null
          tokens_used?: number | null
          topic_fingerprint?: string | null
          user_id?: string
          wechat_message_id?: string | null
        }
        Update: {
          canonical_event_id?: number | null
          canonical_message_id?: string | null
          checkin_time?: string
          created_at?: string
          decision?: string
          error_detail?: string | null
          generation_audit?: NonNullable<Json>
          id?: string
          idempotency_key?: string | null
          input_summary?: string | null
          model?: string | null
          raw_output?: string | null
          tokens_used?: number | null
          topic_fingerprint?: string | null
          user_id?: string
          wechat_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "checkin_logs_canonical_event_fkey"
            columns: ["canonical_event_id"]
            isOneToOne: false
            referencedRelation: "agent_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checkin_logs_canonical_message_fkey"
            columns: ["canonical_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      checkins: {
        Row: {
          checkin_date: string
          created_at: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          checkin_date: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          checkin_date?: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      cli_activity_settings: {
        Row: {
          mode: string
          role: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          mode?: string
          role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          mode?: string
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      cli_wake_schedule: {
        Row: {
          alarm_reason: string
          close_day: boolean
          command_id: string | null
          completed_at: string | null
          created_at: string
          created_by_task_id: string | null
          deadline: string | null
          decision_source: string
          delayed: boolean
          delegated_from: string | null
          diary_missing: boolean | null
          id: string
          kind: string
          local_date: string
          next_note: string
          next_wake_at: string | null
          note: string
          predecessor_id: string | null
          random_slot: number | null
          requested_wake_at: string | null
          role: string
          share_message_id: string | null
          skip_reason: string | null
          started_at: string | null
          status: string
          summary_missing: boolean | null
          task_id: string | null
          user_id: string
          wake_at: string
        }
        ComputedFields: never
        Insert: {
          alarm_reason?: string
          close_day?: boolean
          command_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by_task_id?: string | null
          deadline?: string | null
          decision_source?: string
          delayed?: boolean
          delegated_from?: string | null
          diary_missing?: boolean | null
          id?: string
          kind: string
          local_date: string
          next_note?: string
          next_wake_at?: string | null
          note?: string
          predecessor_id?: string | null
          random_slot?: number | null
          requested_wake_at?: string | null
          role: string
          share_message_id?: string | null
          skip_reason?: string | null
          started_at?: string | null
          status?: string
          summary_missing?: boolean | null
          task_id?: string | null
          user_id: string
          wake_at: string
        }
        Update: {
          alarm_reason?: string
          close_day?: boolean
          command_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by_task_id?: string | null
          deadline?: string | null
          decision_source?: string
          delayed?: boolean
          delegated_from?: string | null
          diary_missing?: boolean | null
          id?: string
          kind?: string
          local_date?: string
          next_note?: string
          next_wake_at?: string | null
          note?: string
          predecessor_id?: string | null
          random_slot?: number | null
          requested_wake_at?: string | null
          role?: string
          share_message_id?: string | null
          skip_reason?: string | null
          started_at?: string | null
          status?: string
          summary_missing?: boolean | null
          task_id?: string | null
          user_id?: string
          wake_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cli_wake_schedule_command_id_fkey"
            columns: ["command_id"]
            isOneToOne: false
            referencedRelation: "syzygy_commands"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cli_wake_schedule_created_by_task_id_fkey"
            columns: ["created_by_task_id"]
            isOneToOne: false
            referencedRelation: "agent_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cli_wake_schedule_predecessor_id_fkey"
            columns: ["predecessor_id"]
            isOneToOne: false
            referencedRelation: "cli_wake_schedule"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cli_wake_schedule_share_message_id_fkey"
            columns: ["share_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cli_wake_schedule_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "agent_tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      codex_control: {
        Row: {
          action: string
          created_at: string | null
          executed_at: string | null
          id: string
          source: string
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string | null
          executed_at?: string | null
          id?: string
          source?: string
          status?: string
          user_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string | null
          executed_at?: string | null
          id?: string
          source?: string
          status?: string
          user_id?: string | null
        }
        Relationships: []
      }
      codex_tasks: {
        Row: {
          completed_at: string | null
          created_at: string | null
          id: string
          result: string | null
          source: string
          started_at: string | null
          status: string
          task: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string | null
          id?: string
          result?: string | null
          source?: string
          started_at?: string | null
          status?: string
          task: string
          user_id?: string | null
        }
        Update: {
          completed_at?: string | null
          created_at?: string | null
          id?: string
          result?: string | null
          source?: string
          started_at?: string | null
          status?: string
          task?: string
          user_id?: string | null
        }
        Relationships: []
      }
      compression_cache: {
        Row: {
          compressed_up_to_message_id: string
          conversation_id: string
          module: string
          summary_text: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          compressed_up_to_message_id: string
          conversation_id: string
          module?: string
          summary_text: string
          updated_at?: string
        }
        Update: {
          compressed_up_to_message_id?: string
          conversation_id?: string
          module?: string
          summary_text?: string
          updated_at?: string
        }
        Relationships: []
      }
      conversation_profiles: {
        Row: {
          active: boolean
          context_recipe: NonNullable<Json>
          conversation_kind: string
          created_at: string
          default_responder_port_key: string
          handler: string
          id: string
          participant_port_keys: string[]
          profile_key: string
          rules_prompt_name: string | null
          session_policy: string
          singleton_session_key: string | null
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          context_recipe: NonNullable<Json>
          conversation_kind: string
          created_at?: string
          default_responder_port_key: string
          handler: string
          id?: string
          participant_port_keys: string[]
          profile_key: string
          rules_prompt_name?: string | null
          session_policy: string
          singleton_session_key?: string | null
          updated_at?: string
          user_id: string
          version: number
        }
        Update: {
          active?: boolean
          context_recipe?: NonNullable<Json>
          conversation_kind?: string
          created_at?: string
          default_responder_port_key?: string
          handler?: string
          id?: string
          participant_port_keys?: string[]
          profile_key?: string
          rules_prompt_name?: string | null
          session_policy?: string
          singleton_session_key?: string | null
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      council_categories: {
        Row: {
          key: string
          label: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          key: string
          label: string
          sort_order: number
        }
        Update: {
          key?: string
          label?: string
          sort_order?: number
        }
        Relationships: []
      }
      current_context_snapshot: {
        Row: {
          created_at: string | null
          id: string
          snapshot_type: string
          stale_after: string | null
          summary_json: Json | null
          summary_text: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          snapshot_type?: string
          stale_after?: string | null
          summary_json?: Json | null
          summary_text: string
          user_id?: string
        }
        Update: {
          created_at?: string | null
          id?: string
          snapshot_type?: string
          stale_after?: string | null
          summary_json?: Json | null
          summary_text?: string
          user_id?: string
        }
        Relationships: []
      }
      daily_status_digest: {
        Row: {
          care_priority: string | null
          created_at: string | null
          date: string
          id: string
          period_of_day: string
          source_range_end: string | null
          source_range_start: string | null
          summary_json: Json | null
          summary_text: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          care_priority?: string | null
          created_at?: string | null
          date: string
          id?: string
          period_of_day: string
          source_range_end?: string | null
          source_range_start?: string | null
          summary_json?: Json | null
          summary_text?: string | null
          user_id?: string
        }
        Update: {
          care_priority?: string | null
          created_at?: string | null
          date?: string
          id?: string
          period_of_day?: string
          source_range_end?: string | null
          source_range_start?: string | null
          summary_json?: Json | null
          summary_text?: string | null
          user_id?: string
        }
        Relationships: []
      }
      device_status: {
        Row: {
          battery_level: number | null
          brightness: number | null
          created_at: string
          device_name: string | null
          id: string
          is_charging: boolean | null
          latitude: number | null
          longitude: number | null
          now_playing: string | null
          now_playing_artist: string | null
          now_playing_title: string | null
          raw_data: Json | null
          source_app: string | null
          step_count: number | null
          steps: number | null
          user_id: string
          weather: string | null
          wifi_name: string | null
        }
        ComputedFields: never
        Insert: {
          battery_level?: number | null
          brightness?: number | null
          created_at?: string
          device_name?: string | null
          id?: string
          is_charging?: boolean | null
          latitude?: number | null
          longitude?: number | null
          now_playing?: string | null
          now_playing_artist?: string | null
          now_playing_title?: string | null
          raw_data?: Json | null
          source_app?: string | null
          step_count?: number | null
          steps?: number | null
          user_id?: string
          weather?: string | null
          wifi_name?: string | null
        }
        Update: {
          battery_level?: number | null
          brightness?: number | null
          created_at?: string
          device_name?: string | null
          id?: string
          is_charging?: boolean | null
          latitude?: number | null
          longitude?: number | null
          now_playing?: string | null
          now_playing_artist?: string | null
          now_playing_title?: string | null
          raw_data?: Json | null
          source_app?: string | null
          step_count?: number | null
          steps?: number | null
          user_id?: string
          weather?: string | null
          wifi_name?: string | null
        }
        Relationships: []
      }
      device_tokens: {
        Row: {
          app_version: string | null
          created_at: string
          device_name: string | null
          enabled: boolean
          expo_push_token: string
          id: string
          last_seen_at: string | null
          native_push_token: string | null
          platform: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          app_version?: string | null
          created_at?: string
          device_name?: string | null
          enabled?: boolean
          expo_push_token: string
          id?: string
          last_seen_at?: string | null
          native_push_token?: string | null
          platform: string
          user_id: string
        }
        Update: {
          app_version?: string | null
          created_at?: string
          device_name?: string | null
          enabled?: boolean
          expo_push_token?: string
          id?: string
          last_seen_at?: string | null
          native_push_token?: string | null
          platform?: string
          user_id?: string
        }
        Relationships: []
      }
      diary_comments: {
        Row: {
          author: string
          content: string
          created_at: string
          entry_id: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author?: string
          content: string
          created_at?: string
          entry_id: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          author?: string
          content?: string
          created_at?: string
          entry_id?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "diary_comments_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "diary_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      diary_entries: {
        Row: {
          activity_type: string
          author: string
          content: string
          created_at: string
          entry_date: string
          id: string
          metadata: NonNullable<Json>
          mood: string | null
          shared_at: string | null
          title: string | null
          updated_at: string
          user_id: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          activity_type?: string
          author?: string
          content: string
          created_at?: string
          entry_date?: string
          id?: string
          metadata?: NonNullable<Json>
          mood?: string | null
          shared_at?: string | null
          title?: string | null
          updated_at?: string
          user_id: string
          visibility?: string
        }
        Update: {
          activity_type?: string
          author?: string
          content?: string
          created_at?: string
          entry_date?: string
          id?: string
          metadata?: NonNullable<Json>
          mood?: string | null
          shared_at?: string | null
          title?: string | null
          updated_at?: string
          user_id?: string
          visibility?: string
        }
        Relationships: []
      }
      diary_locks: {
        Row: {
          author: string
          created_at: string
          hint: string | null
          password_hash: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author: string
          created_at?: string
          hint?: string | null
          password_hash: string
          updated_at?: string
          user_id: string
        }
        Update: {
          author?: string
          created_at?: string
          hint?: string | null
          password_hash?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      diary_unlocks: {
        Row: {
          author: string
          unlocked_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author: string
          unlocked_at?: string
          user_id: string
        }
        Update: {
          author?: string
          unlocked_at?: string
          user_id?: string
        }
        Relationships: []
      }
      enabled_models: {
        Row: {
          capabilities: NonNullable<Json>
          context_length: number | null
          display_name: string | null
          enabled_at: string
          id: string
          is_default: boolean
          metadata: NonNullable<Json>
          model_id: string
          provider_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          capabilities?: NonNullable<Json>
          context_length?: number | null
          display_name?: string | null
          enabled_at?: string
          id?: string
          is_default?: boolean
          metadata?: NonNullable<Json>
          model_id: string
          provider_id: string
          user_id: string
        }
        Update: {
          capabilities?: NonNullable<Json>
          context_length?: number | null
          display_name?: string | null
          enabled_at?: string
          id?: string
          is_default?: boolean
          metadata?: NonNullable<Json>
          model_id?: string
          provider_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "enabled_models_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "llm_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      event_entries: {
        Row: {
          content: string
          created_at: string
          entry_date: string
          id: string
          source: string
          thread_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          entry_date?: string
          id?: string
          source?: string
          thread_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          entry_date?: string
          id?: string
          source?: string
          thread_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_entries_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "event_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      event_threads: {
        Row: {
          created_at: string
          current_status: string
          emoji_group: string | null
          ended_on: string | null
          id: string
          started_on: string
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_status?: string
          emoji_group?: string | null
          ended_on?: string | null
          id?: string
          started_on?: string
          status?: string
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          current_status?: string
          emoji_group?: string | null
          ended_on?: string | null
          id?: string
          started_on?: string
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      forum_ai_profiles: {
        Row: {
          api_base_url: string | null
          context_token_limit: number
          created_at: string
          enabled: boolean
          id: string
          model: string
          name: string
          slot_index: number
          system_prompt: string
          temperature: number | null
          top_p: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          api_base_url?: string | null
          context_token_limit?: number
          created_at?: string
          enabled?: boolean
          id?: string
          model?: string
          name?: string
          slot_index: number
          system_prompt?: string
          temperature?: number | null
          top_p?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          api_base_url?: string | null
          context_token_limit?: number
          created_at?: string
          enabled?: boolean
          id?: string
          model?: string
          name?: string
          slot_index?: number
          system_prompt?: string
          temperature?: number | null
          top_p?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      forum_replies: {
        Row: {
          author_name: string
          author_slot: number | null
          author_type: string
          body: string
          created_at: string
          id: string
          parent_id: string | null
          reply_to_author_name: string
          reply_to_reply_id: string | null
          thread_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author_name?: string
          author_slot?: number | null
          author_type: string
          body?: string
          created_at?: string
          id?: string
          parent_id?: string | null
          reply_to_author_name?: string
          reply_to_reply_id?: string | null
          thread_id: string
          user_id: string
        }
        Update: {
          author_name?: string
          author_slot?: number | null
          author_type?: string
          body?: string
          created_at?: string
          id?: string
          parent_id?: string | null
          reply_to_author_name?: string
          reply_to_reply_id?: string | null
          thread_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "forum_replies_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "forum_replies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forum_replies_reply_to_reply_id_fkey"
            columns: ["reply_to_reply_id"]
            isOneToOne: false
            referencedRelation: "forum_replies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forum_replies_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "forum_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      forum_threads: {
        Row: {
          author_name: string
          author_slot: number | null
          author_type: string
          body: string
          created_at: string
          id: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author_name?: string
          author_slot?: number | null
          author_type: string
          body?: string
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          author_name?: string
          author_slot?: number | null
          author_type?: string
          body?: string
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      generation_ports: {
        Row: {
          active: boolean
          created_at: string
          id: string
          identity_prompt_name: string
          model_channel_name: string | null
          port_key: string
          runtime_kind: string
          sop_ref: string | null
          sop_source: string | null
          style_prompt_name: string | null
          target_role: string | null
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          identity_prompt_name: string
          model_channel_name?: string | null
          port_key: string
          runtime_kind: string
          sop_ref?: string | null
          sop_source?: string | null
          style_prompt_name?: string | null
          target_role?: string | null
          updated_at?: string
          user_id: string
          version: number
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          identity_prompt_name?: string
          model_channel_name?: string | null
          port_key?: string
          runtime_kind?: string
          sop_ref?: string | null
          sop_source?: string | null
          style_prompt_name?: string | null
          target_role?: string | null
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "generation_ports_model_channel_fkey"
            columns: ["user_id", "model_channel_name"]
            isOneToOne: false
            referencedRelation: "channel_config"
            referencedColumns: ["user_id", "channel_name"]
          },
        ]
      }
      health_daily_steps: {
        Row: {
          availability: string
          day: string
          end_at: string
          start_at: string
          steps: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          availability: string
          day: string
          end_at: string
          start_at: string
          steps?: number | null
          user_id: string
        }
        Update: {
          availability?: string
          day?: string
          end_at?: string
          start_at?: string
          steps?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_daily_steps_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "health_steps_access"
            referencedColumns: ["user_id"]
          },
        ]
      }
      health_steps_access: {
        Row: {
          collected_at: string | null
          consent_version: number
          data_version: number
          mode: string
          payload_digest: string | null
          received_at: string | null
          sample_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          collected_at?: string | null
          consent_version?: number
          data_version?: number
          mode?: string
          payload_digest?: string | null
          received_at?: string | null
          sample_id?: string | null
          user_id: string
        }
        Update: {
          collected_at?: string | null
          consent_version?: number
          data_version?: number
          mode?: string
          payload_digest?: string | null
          received_at?: string | null
          sample_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      ideas: {
        Row: {
          captured_by: string
          category: string | null
          content: string
          created_at: string | null
          id: string
          source_context: string | null
          status: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          captured_by: string
          category?: string | null
          content: string
          created_at?: string | null
          id?: string
          source_context?: string | null
          status?: string | null
          user_id?: string
        }
        Update: {
          captured_by?: string
          category?: string | null
          content?: string
          created_at?: string | null
          id?: string
          source_context?: string | null
          status?: string | null
          user_id?: string
        }
        Relationships: []
      }
      knowledge_folders: {
        Row: {
          created_at: string | null
          description: string | null
          icon: string | null
          id: string
          name: string
          parent_id: string | null
          sort_order: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          icon?: string | null
          id?: string
          name: string
          parent_id?: string | null
          sort_order?: number | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          icon?: string | null
          id?: string
          name?: string
          parent_id?: string | null
          sort_order?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_folders_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "knowledge_folders"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_edges: {
        Row: {
          created_at: string | null
          description: string | null
          edge_type: string
          from_node_id: string
          id: string
          strength: number | null
          to_node_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          edge_type: string
          from_node_id: string
          id?: string
          strength?: number | null
          to_node_id: string
        }
        Update: {
          created_at?: string | null
          description?: string | null
          edge_type?: string
          from_node_id?: string
          id?: string
          strength?: number | null
          to_node_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "learning_edges_from_node_id_fkey"
            columns: ["from_node_id"]
            isOneToOne: false
            referencedRelation: "learning_nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "learning_edges_to_node_id_fkey"
            columns: ["to_node_id"]
            isOneToOne: false
            referencedRelation: "learning_nodes"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_nodes: {
        Row: {
          content: string | null
          created_at: string | null
          folder_id: string | null
          id: string
          metadata: Json | null
          node_type: string
          tags: string[] | null
          title: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          content?: string | null
          created_at?: string | null
          folder_id?: string | null
          id?: string
          metadata?: Json | null
          node_type: string
          tags?: string[] | null
          title: string
          updated_at?: string | null
        }
        Update: {
          content?: string | null
          created_at?: string | null
          folder_id?: string | null
          id?: string
          metadata?: Json | null
          node_type?: string
          tags?: string[] | null
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "learning_nodes_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "knowledge_folders"
            referencedColumns: ["id"]
          },
        ]
      }
      letter_conversations: {
        Row: {
          conversation_id: string
          created_at: string
          letter_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          letter_id: string
          user_id?: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          letter_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "letter_conversations_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "letter_conversations_letter_id_fkey"
            columns: ["letter_id"]
            isOneToOne: false
            referencedRelation: "letters"
            referencedColumns: ["id"]
          },
        ]
      }
      letters: {
        Row: {
          content: string
          conversation_id: string | null
          created_at: string
          id: string
          is_read: boolean
          metadata: Json | null
          model: string
          module: string
          trigger_reason: string | null
          trigger_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          conversation_id?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          metadata?: Json | null
          model: string
          module?: string
          trigger_reason?: string | null
          trigger_type?: string
          user_id?: string
        }
        Update: {
          content?: string
          conversation_id?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          metadata?: Json | null
          model?: string
          module?: string
          trigger_reason?: string | null
          trigger_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "letters_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      llm_providers: {
        Row: {
          active: boolean
          api_key: string
          base_url: string
          created_at: string
          display_name: string
          id: string
          name: string
          priority: number
          relay_shield_mode: string
          secret_name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          api_key?: string
          base_url: string
          created_at?: string
          display_name: string
          id?: string
          name: string
          priority?: number
          relay_shield_mode?: string
          secret_name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          api_key?: string
          base_url?: string
          created_at?: string
          display_name?: string
          id?: string
          name?: string
          priority?: number
          relay_shield_mode?: string
          secret_name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      llm_usage: {
        Row: {
          cache_write_tokens: number | null
          cached_tokens: number | null
          completion_tokens: number | null
          context_build_ms: number | null
          conversation_id: string | null
          cost_usd: number | null
          created_at: string
          db_fetch_ms: number | null
          duplicate_search_calls_prevented: number
          duplicate_tool_calls_prevented: number
          final_persistence_ms: number | null
          history_bytes: number | null
          id: string
          metadata: NonNullable<Json>
          model: string | null
          module: string | null
          prompt_tokens: number | null
          provider: string | null
          provider_ttft_ms: number | null
          raw: Json | null
          request_payload_bytes: number | null
          retrieval_bytes: number | null
          retrieval_ms: number | null
          stream_duration_ms: number | null
          success: boolean | null
          system_prompt_bytes: number | null
          tool_rounds: number | null
          tool_schema_bytes: number | null
          total_latency_ms: number | null
          total_tokens: number | null
        }
        ComputedFields: never
        Insert: {
          cache_write_tokens?: number | null
          cached_tokens?: number | null
          completion_tokens?: number | null
          context_build_ms?: number | null
          conversation_id?: string | null
          cost_usd?: number | null
          created_at?: string
          db_fetch_ms?: number | null
          duplicate_search_calls_prevented?: number
          duplicate_tool_calls_prevented?: number
          final_persistence_ms?: number | null
          history_bytes?: number | null
          id?: string
          metadata?: NonNullable<Json>
          model?: string | null
          module?: string | null
          prompt_tokens?: number | null
          provider?: string | null
          provider_ttft_ms?: number | null
          raw?: Json | null
          request_payload_bytes?: number | null
          retrieval_bytes?: number | null
          retrieval_ms?: number | null
          stream_duration_ms?: number | null
          success?: boolean | null
          system_prompt_bytes?: number | null
          tool_rounds?: number | null
          tool_schema_bytes?: number | null
          total_latency_ms?: number | null
          total_tokens?: number | null
        }
        Update: {
          cache_write_tokens?: number | null
          cached_tokens?: number | null
          completion_tokens?: number | null
          context_build_ms?: number | null
          conversation_id?: string | null
          cost_usd?: number | null
          created_at?: string
          db_fetch_ms?: number | null
          duplicate_search_calls_prevented?: number
          duplicate_tool_calls_prevented?: number
          final_persistence_ms?: number | null
          history_bytes?: number | null
          id?: string
          metadata?: NonNullable<Json>
          model?: string | null
          module?: string | null
          prompt_tokens?: number | null
          provider?: string | null
          provider_ttft_ms?: number | null
          raw?: Json | null
          request_payload_bytes?: number | null
          retrieval_bytes?: number | null
          retrieval_ms?: number | null
          stream_duration_ms?: number | null
          success?: boolean | null
          system_prompt_bytes?: number | null
          tool_rounds?: number | null
          tool_schema_bytes?: number | null
          total_latency_ms?: number | null
          total_tokens?: number | null
        }
        Relationships: []
      }
      lounge_members: {
        Row: {
          color: string
          display_name: string
          emoji: string
          sender: string
        }
        ComputedFields: never
        Insert: {
          color: string
          display_name: string
          emoji: string
          sender: string
        }
        Update: {
          color?: string
          display_name?: string
          emoji?: string
          sender?: string
        }
        Relationships: []
      }
      lounge_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          mentions: string[]
          meta: NonNullable<Json>
          sender: string
          sofa_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          mentions?: string[]
          meta?: NonNullable<Json>
          sender: string
          sofa_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          mentions?: string[]
          meta?: NonNullable<Json>
          sender?: string
          sofa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lounge_messages_sofa_id_fkey"
            columns: ["sofa_id"]
            isOneToOne: false
            referencedRelation: "lounge_sofas"
            referencedColumns: ["id"]
          },
        ]
      }
      lounge_sofas: {
        Row: {
          created_at: string
          icon: string
          icon_color: string
          id: string
          kind: string
          name: string
          session_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          icon?: string
          icon_color?: string
          id?: string
          kind?: string
          name: string
          session_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          icon?: string
          icon_color?: string
          id?: string
          kind?: string
          name?: string
          session_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lounge_sofas_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: true
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      mailbox_messages: {
        Row: {
          attachments: NonNullable<Json>
          created_at: string
          envelope_from: string
          envelope_to: string
          from_address: string | null
          from_name: string | null
          id: string
          message_id: string | null
          metadata: NonNullable<Json>
          raw_size: number | null
          read_at: string | null
          received_at: string
          sent_at: string | null
          status: string
          subject: string | null
          text_body: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          created_at?: string
          envelope_from: string
          envelope_to: string
          from_address?: string | null
          from_name?: string | null
          id?: string
          message_id?: string | null
          metadata?: NonNullable<Json>
          raw_size?: number | null
          read_at?: string | null
          received_at?: string
          sent_at?: string | null
          status?: string
          subject?: string | null
          text_body?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          attachments?: NonNullable<Json>
          created_at?: string
          envelope_from?: string
          envelope_to?: string
          from_address?: string | null
          from_name?: string | null
          id?: string
          message_id?: string | null
          metadata?: NonNullable<Json>
          raw_size?: number | null
          read_at?: string | null
          received_at?: string
          sent_at?: string | null
          status?: string
          subject?: string | null
          text_body?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      memo_entries: {
        Row: {
          content: string
          created_at: string | null
          id: string
          is_deleted: boolean | null
          is_pinned: boolean | null
          source: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string | null
          id?: string
          is_deleted?: boolean | null
          is_pinned?: boolean | null
          source?: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string | null
          id?: string
          is_deleted?: boolean | null
          is_pinned?: boolean | null
          source?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      memo_entry_tags: {
        Row: {
          memo_entry_id: string
          memo_tag_id: string
        }
        ComputedFields: never
        Insert: {
          memo_entry_id: string
          memo_tag_id: string
        }
        Update: {
          memo_entry_id?: string
          memo_tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memo_entry_tags_memo_entry_id_fkey"
            columns: ["memo_entry_id"]
            isOneToOne: false
            referencedRelation: "memo_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memo_entry_tags_memo_tag_id_fkey"
            columns: ["memo_tag_id"]
            isOneToOne: false
            referencedRelation: "memo_tags"
            referencedColumns: ["id"]
          },
        ]
      }
      memo_tags: {
        Row: {
          created_at: string | null
          id: string
          name: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          name: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string
          user_id?: string
        }
        Relationships: []
      }
      memory_entries: {
        Row: {
          content: string
          created_at: string
          id: string
          is_deleted: boolean
          source: string
          status: string
          superseded_by: string | null
          updated_at: string
          user_id: string
          valid_from: string
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          is_deleted?: boolean
          source: string
          status: string
          superseded_by?: string | null
          updated_at?: string
          user_id: string
          valid_from?: string
          valid_until?: string | null
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          is_deleted?: boolean
          source?: string
          status?: string
          superseded_by?: string | null
          updated_at?: string
          user_id?: string
          valid_from?: string
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "memory_entries_superseded_by_fkey"
            columns: ["superseded_by"]
            isOneToOne: false
            referencedRelation: "memory_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          branch_position: number | null
          client_created_at: string | null
          client_id: string | null
          content: string
          created_at: string
          external_message_id: string | null
          external_parent_message_id: string | null
          id: string
          import_source: string | null
          meta: NonNullable<Json>
          parent_message_id: string | null
          reply_to_id: string | null
          role: string
          sender_key: string | null
          session_id: string
          source_metadata: NonNullable<Json>
          target_sender_keys: string[] | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          branch_position?: number | null
          client_created_at?: string | null
          client_id?: string | null
          content?: string
          created_at?: string
          external_message_id?: string | null
          external_parent_message_id?: string | null
          id?: string
          import_source?: string | null
          meta?: NonNullable<Json>
          parent_message_id?: string | null
          reply_to_id?: string | null
          role: string
          sender_key?: string | null
          session_id: string
          source_metadata?: NonNullable<Json>
          target_sender_keys?: string[] | null
          user_id?: string
        }
        Update: {
          branch_position?: number | null
          client_created_at?: string | null
          client_id?: string | null
          content?: string
          created_at?: string
          external_message_id?: string | null
          external_parent_message_id?: string | null
          id?: string
          import_source?: string | null
          meta?: NonNullable<Json>
          parent_message_id?: string | null
          reply_to_id?: string | null
          role?: string
          sender_key?: string | null
          session_id?: string
          source_metadata?: NonNullable<Json>
          target_sender_keys?: string[] | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_parent_same_session_fkey"
            columns: ["user_id", "session_id", "parent_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["user_id", "session_id", "id"]
          },
          {
            foreignKeyName: "messages_reply_same_session_fkey"
            columns: ["session_id", "reply_to_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["session_id", "id"]
          },
          {
            foreignKeyName: "messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      music_now_playing: {
        Row: {
          artists: string | null
          device: string | null
          duration_ms: number | null
          pick_id: string | null
          position_at: string
          position_ms: number
          song_id: number | null
          state: string
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          artists?: string | null
          device?: string | null
          duration_ms?: number | null
          pick_id?: string | null
          position_at?: string
          position_ms?: number
          song_id?: number | null
          state?: string
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          artists?: string | null
          device?: string | null
          duration_ms?: number | null
          pick_id?: string | null
          position_at?: string
          position_ms?: number
          song_id?: number | null
          state?: string
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "music_now_playing_pick_fk"
            columns: ["user_id", "pick_id"]
            isOneToOne: false
            referencedRelation: "music_song_picks"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      music_search_requests: {
        Row: {
          created_at: string
          error: string | null
          id: string
          query: string
          requested_by: string
          resolved_at: string | null
          results: Json | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          id?: string
          query: string
          requested_by?: string
          resolved_at?: string | null
          results?: Json | null
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          error?: string | null
          id?: string
          query?: string
          requested_by?: string
          resolved_at?: string | null
          results?: Json | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      music_song_picks: {
        Row: {
          album: string | null
          artists: string | null
          cover_url: string | null
          created_at: string
          duration_ms: number | null
          encrypted_id: string | null
          id: string
          note: string | null
          picked_by: string
          playlist_sync_status: string
          playlist_synced_at: string | null
          song_id: number
          status: string
          sync_error: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          album?: string | null
          artists?: string | null
          cover_url?: string | null
          created_at?: string
          duration_ms?: number | null
          encrypted_id?: string | null
          id?: string
          note?: string | null
          picked_by?: string
          playlist_sync_status?: string
          playlist_synced_at?: string | null
          song_id: number
          status?: string
          sync_error?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          album?: string | null
          artists?: string | null
          cover_url?: string | null
          created_at?: string
          duration_ms?: number | null
          encrypted_id?: string | null
          id?: string
          note?: string | null
          picked_by?: string
          playlist_sync_status?: string
          playlist_synced_at?: string | null
          song_id?: number
          status?: string
          sync_error?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      music_tracks: {
        Row: {
          attempts: number
          error: string | null
          lyric: string | null
          play_url: string | null
          quality: string | null
          requested_at: string
          resolved_at: string | null
          song_id: number
          status: string
          translated_lyric: string | null
          updated_at: string
          url_expires_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          error?: string | null
          lyric?: string | null
          play_url?: string | null
          quality?: string | null
          requested_at?: string
          resolved_at?: string | null
          song_id: number
          status?: string
          translated_lyric?: string | null
          updated_at?: string
          url_expires_at?: string | null
          user_id: string
        }
        Update: {
          attempts?: number
          error?: string | null
          lyric?: string | null
          play_url?: string | null
          quality?: string | null
          requested_at?: string
          resolved_at?: string | null
          song_id?: number
          status?: string
          translated_lyric?: string | null
          updated_at?: string
          url_expires_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      notification_events: {
        Row: {
          agent_event_id: number | null
          channel: string
          created_at: string
          error_message: string | null
          id: string
          receipt_checked_at: string | null
          sent_at: string | null
          status: string
          target: string | null
          ticket_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agent_event_id?: number | null
          channel: string
          created_at?: string
          error_message?: string | null
          id?: string
          receipt_checked_at?: string | null
          sent_at?: string | null
          status?: string
          target?: string | null
          ticket_id?: string | null
          user_id: string
        }
        Update: {
          agent_event_id?: number | null
          channel?: string
          created_at?: string
          error_message?: string | null
          id?: string
          receipt_checked_at?: string | null
          sent_at?: string | null
          status?: string
          target?: string | null
          ticket_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_events_agent_event_id_fkey"
            columns: ["agent_event_id"]
            isOneToOne: false
            referencedRelation: "agent_events"
            referencedColumns: ["id"]
          },
        ]
      }
      novel_books: {
        Row: {
          characters: Json | null
          created_at: string | null
          description: string | null
          id: string
          model_config: Json | null
          outline: string | null
          status: string
          summary: string | null
          title: string
          updated_at: string | null
          user_id: string | null
          world_setting: string | null
        }
        ComputedFields: never
        Insert: {
          characters?: Json | null
          created_at?: string | null
          description?: string | null
          id?: string
          model_config?: Json | null
          outline?: string | null
          status?: string
          summary?: string | null
          title: string
          updated_at?: string | null
          user_id?: string | null
          world_setting?: string | null
        }
        Update: {
          characters?: Json | null
          created_at?: string | null
          description?: string | null
          id?: string
          model_config?: Json | null
          outline?: string | null
          status?: string
          summary?: string | null
          title?: string
          updated_at?: string | null
          user_id?: string | null
          world_setting?: string | null
        }
        Relationships: []
      }
      novel_chapters: {
        Row: {
          book_id: string | null
          chapter_number: number
          content: string | null
          created_at: string | null
          director_note: string | null
          id: string
          status: string
          summary: string | null
          title: string | null
          updated_at: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          book_id?: string | null
          chapter_number: number
          content?: string | null
          created_at?: string | null
          director_note?: string | null
          id?: string
          status?: string
          summary?: string | null
          title?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Update: {
          book_id?: string | null
          chapter_number?: number
          content?: string | null
          created_at?: string | null
          director_note?: string | null
          id?: string
          status?: string
          summary?: string | null
          title?: string | null
          updated_at?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "novel_chapters_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "novel_books"
            referencedColumns: ["id"]
          },
        ]
      }
      outbound_messages: {
        Row: {
          content: string
          created_at: string | null
          id: string
          sent_at: string | null
          source: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string | null
          id?: string
          sent_at?: string | null
          source?: string | null
          status?: string
          user_id?: string
        }
        Update: {
          content?: string
          created_at?: string | null
          id?: string
          sent_at?: string | null
          source?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      pending_wechat_messages: {
        Row: {
          content: string
          created_at: string
          delivered_at: string | null
          id: string
          idempotency_key: string | null
          last_error: string | null
          locked_at: string | null
          metadata: Json | null
          processing_by: string | null
          retry_count: number
          sent_at: string | null
          source: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          delivered_at?: string | null
          id?: string
          idempotency_key?: string | null
          last_error?: string | null
          locked_at?: string | null
          metadata?: Json | null
          processing_by?: string | null
          retry_count?: number
          sent_at?: string | null
          source?: string
          status?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          delivered_at?: string | null
          id?: string
          idempotency_key?: string | null
          last_error?: string | null
          locked_at?: string | null
          metadata?: Json | null
          processing_by?: string | null
          retry_count?: number
          sent_at?: string | null
          source?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      print_capsules: {
        Row: {
          batch_id: string | null
          content: string
          created_at: string | null
          created_by: string
          hidden_until_printed: boolean | null
          id: string
          paper_size: string | null
          printed_at: string | null
          scheduled_print_week: string | null
          sort_order: number | null
          status: string
          title: string
          trigger_reason: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          batch_id?: string | null
          content: string
          created_at?: string | null
          created_by: string
          hidden_until_printed?: boolean | null
          id?: string
          paper_size?: string | null
          printed_at?: string | null
          scheduled_print_week?: string | null
          sort_order?: number | null
          status?: string
          title: string
          trigger_reason?: string | null
          type: string
          user_id?: string
        }
        Update: {
          batch_id?: string | null
          content?: string
          created_at?: string | null
          created_by?: string
          hidden_until_printed?: boolean | null
          id?: string
          paper_size?: string | null
          printed_at?: string | null
          scheduled_print_week?: string | null
          sort_order?: number | null
          status?: string
          title?: string
          trigger_reason?: string | null
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      prompt_templates: {
        Row: {
          active: boolean
          category: string
          content: string
          created_at: string
          description: string
          id: string
          name: string
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category: string
          content: string
          created_at?: string
          description?: string
          id?: string
          name: string
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          active?: boolean
          category?: string
          content?: string
          created_at?: string
          description?: string
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: []
      }
      provider_models: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          is_default: boolean
          model_id: string
          model_type: string
          provider_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          is_default?: boolean
          model_id: string
          model_type?: string
          provider_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          is_default?: boolean
          model_id?: string
          model_type?: string
          provider_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "provider_models_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "providers"
            referencedColumns: ["id"]
          },
        ]
      }
      providers: {
        Row: {
          api_base_url: string
          created_at: string
          enabled: boolean
          id: string
          name: string
          priority: number
          secret_name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          api_base_url: string
          created_at?: string
          enabled?: boolean
          id?: string
          name: string
          priority?: number
          secret_name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          api_base_url?: string
          created_at?: string
          enabled?: boolean
          id?: string
          name?: string
          priority?: number
          secret_name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string | null
          endpoint: string
          id: string
          p256dh: string
          platform: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string | null
          endpoint: string
          id?: string
          p256dh: string
          platform?: string
          updated_at?: string | null
          user_id?: string
        }
        Update: {
          auth?: string
          created_at?: string | null
          endpoint?: string
          id?: string
          p256dh?: string
          platform?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      rp_messages: {
        Row: {
          branch_position: number | null
          client_created_at: string | null
          client_id: string | null
          content: string
          created_at: string
          id: string
          meta: NonNullable<Json>
          parent_message_id: string | null
          role: string
          session_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          branch_position?: number | null
          client_created_at?: string | null
          client_id?: string | null
          content: string
          created_at?: string
          id?: string
          meta?: NonNullable<Json>
          parent_message_id?: string | null
          role: string
          session_id: string
          user_id: string
        }
        Update: {
          branch_position?: number | null
          client_created_at?: string | null
          client_id?: string | null
          content?: string
          created_at?: string
          id?: string
          meta?: NonNullable<Json>
          parent_message_id?: string | null
          role?: string
          session_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rp_messages_parent_same_session_fkey"
            columns: ["user_id", "session_id", "parent_message_id"]
            isOneToOne: false
            referencedRelation: "rp_messages"
            referencedColumns: ["user_id", "session_id", "id"]
          },
          {
            foreignKeyName: "rp_messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "rp_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      rp_npc_cards: {
        Row: {
          api_config: NonNullable<Json>
          avatar_bg: string | null
          avatar_initial: string | null
          created_at: string
          display_name: string
          enabled: boolean
          id: string
          model_config: NonNullable<Json>
          session_id: string
          system_prompt: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          api_config?: NonNullable<Json>
          avatar_bg?: string | null
          avatar_initial?: string | null
          created_at?: string
          display_name: string
          enabled?: boolean
          id?: string
          model_config?: NonNullable<Json>
          session_id: string
          system_prompt?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          api_config?: NonNullable<Json>
          avatar_bg?: string | null
          avatar_initial?: string | null
          created_at?: string
          display_name?: string
          enabled?: boolean
          id?: string
          model_config?: NonNullable<Json>
          session_id?: string
          system_prompt?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rp_npc_cards_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "rp_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      rp_session_groups: {
        Row: {
          created_at: string | null
          id: string
          session_id: string
          story_group_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          session_id: string
          story_group_id: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          session_id?: string
          story_group_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rp_session_groups_story_group_id_fkey"
            columns: ["story_group_id"]
            isOneToOne: false
            referencedRelation: "rp_story_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      rp_sessions: {
        Row: {
          archived_at: string | null
          created_at: string
          current_message_id: string | null
          id: string
          is_archived: boolean
          player_avatar_url: string | null
          player_display_name: string | null
          root_message_id: string | null
          rp_context_token_limit: number | null
          rp_keep_recent_messages: number | null
          settings: NonNullable<Json>
          tile_color: string | null
          title: string | null
          updated_at: string
          user_id: string
          worldbook_text: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          current_message_id?: string | null
          id?: string
          is_archived?: boolean
          player_avatar_url?: string | null
          player_display_name?: string | null
          root_message_id?: string | null
          rp_context_token_limit?: number | null
          rp_keep_recent_messages?: number | null
          settings?: NonNullable<Json>
          tile_color?: string | null
          title?: string | null
          updated_at?: string
          user_id: string
          worldbook_text?: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          current_message_id?: string | null
          id?: string
          is_archived?: boolean
          player_avatar_url?: string | null
          player_display_name?: string | null
          root_message_id?: string | null
          rp_context_token_limit?: number | null
          rp_keep_recent_messages?: number | null
          settings?: NonNullable<Json>
          tile_color?: string | null
          title?: string | null
          updated_at?: string
          user_id?: string
          worldbook_text?: string
        }
        Relationships: []
      }
      rp_story_groups: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          name: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          name: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          name?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      scheduled_wakeup: {
        Row: {
          cancelled_at: string | null
          created_at: string | null
          created_by: string
          delivered_at: string | null
          id: string
          message: string
          recurrence_rule: string | null
          status: string
          timezone: string | null
          trigger_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          created_at?: string | null
          created_by: string
          delivered_at?: string | null
          id?: string
          message: string
          recurrence_rule?: string | null
          status?: string
          timezone?: string | null
          trigger_at: string
          user_id?: string
        }
        Update: {
          cancelled_at?: string | null
          created_at?: string | null
          created_by?: string
          delivered_at?: string | null
          id?: string
          message?: string
          recurrence_rule?: string | null
          status?: string
          timezone?: string | null
          trigger_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sessions: {
        Row: {
          archived_at: string | null
          context_revision: number
          conversation_kind: string
          conversation_profile_key: string | null
          created_at: string
          cross_thread_handoff_enabled: boolean
          current_message_id: string | null
          external_conversation_id: string | null
          handler: string
          id: string
          import_source: string | null
          imported_at: string | null
          is_archived: boolean
          optional_skill_prompt_names: string[]
          override_model: string | null
          override_reasoning: boolean | null
          root_message_id: string | null
          routing_config: NonNullable<Json>
          session_key: string | null
          skill_prompt_names: string[]
          source_metadata: NonNullable<Json>
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          context_revision?: number
          conversation_kind?: string
          conversation_profile_key?: string | null
          created_at?: string
          cross_thread_handoff_enabled?: boolean
          current_message_id?: string | null
          external_conversation_id?: string | null
          handler?: string
          id?: string
          import_source?: string | null
          imported_at?: string | null
          is_archived?: boolean
          optional_skill_prompt_names?: string[]
          override_model?: string | null
          override_reasoning?: boolean | null
          root_message_id?: string | null
          routing_config?: NonNullable<Json>
          session_key?: string | null
          skill_prompt_names?: string[]
          source_metadata?: NonNullable<Json>
          title?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          archived_at?: string | null
          context_revision?: number
          conversation_kind?: string
          conversation_profile_key?: string | null
          created_at?: string
          cross_thread_handoff_enabled?: boolean
          current_message_id?: string | null
          external_conversation_id?: string | null
          handler?: string
          id?: string
          import_source?: string | null
          imported_at?: string | null
          is_archived?: boolean
          optional_skill_prompt_names?: string[]
          override_model?: string | null
          override_reasoning?: boolean | null
          root_message_id?: string | null
          routing_config?: NonNullable<Json>
          session_key?: string | null
          skill_prompt_names?: string[]
          source_metadata?: NonNullable<Json>
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      snack_posts: {
        Row: {
          assist_type: string
          content: string
          created_at: string
          exercise_mode: string
          id: string
          is_deleted: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assist_type?: string
          content?: string
          created_at?: string
          exercise_mode?: string
          id?: string
          is_deleted?: boolean
          updated_at?: string
          user_id?: string
        }
        Update: {
          assist_type?: string
          content?: string
          created_at?: string
          exercise_mode?: string
          id?: string
          is_deleted?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      snack_replies: {
        Row: {
          content: string
          created_at: string
          id: string
          is_deleted: boolean
          meta: NonNullable<Json>
          post_id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content?: string
          created_at?: string
          id?: string
          is_deleted?: boolean
          meta?: NonNullable<Json>
          post_id: string
          role?: string
          user_id?: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          is_deleted?: boolean
          meta?: NonNullable<Json>
          post_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "snack_replies_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "snack_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      special_dates: {
        Row: {
          created_at: string | null
          day: number
          enabled: boolean
          id: string
          label: string
          month: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          day: number
          enabled?: boolean
          id?: string
          label?: string
          month: number
          user_id?: string
        }
        Update: {
          created_at?: string | null
          day?: number
          enabled?: boolean
          id?: string
          label?: string
          month?: number
          user_id?: string
        }
        Relationships: []
      }
      stash_comments: {
        Row: {
          author: string
          content: string
          created_at: string
          id: string
          item_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author?: string
          content: string
          created_at?: string
          id?: string
          item_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          author?: string
          content?: string
          created_at?: string
          id?: string
          item_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stash_comments_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "stash_items"
            referencedColumns: ["id"]
          },
        ]
      }
      stash_folders: {
        Row: {
          created_at: string
          description: string | null
          icon: string | null
          icon_color: string
          id: string
          name: string
          parent_id: string | null
          sort_order: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          icon?: string | null
          icon_color?: string
          id?: string
          name: string
          parent_id?: string | null
          sort_order?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          icon?: string | null
          icon_color?: string
          id?: string
          name?: string
          parent_id?: string | null
          sort_order?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stash_folders_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "stash_folders"
            referencedColumns: ["id"]
          },
        ]
      }
      stash_items: {
        Row: {
          added_by: string
          content: string | null
          created_at: string
          eaten_at: string | null
          folder_id: string | null
          id: string
          metadata: NonNullable<Json>
          status: string
          tags: string[]
          title: string
          updated_at: string
          url: string | null
          url_key: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string
          content?: string | null
          created_at?: string
          eaten_at?: string | null
          folder_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          status?: string
          tags?: string[]
          title: string
          updated_at?: string
          url?: string | null
          url_key?: string | null
          user_id: string
        }
        Update: {
          added_by?: string
          content?: string | null
          created_at?: string
          eaten_at?: string | null
          folder_id?: string | null
          id?: string
          metadata?: NonNullable<Json>
          status?: string
          tags?: string[]
          title?: string
          updated_at?: string
          url?: string | null
          url_key?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stash_items_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "stash_folders"
            referencedColumns: ["id"]
          },
        ]
      }
      syzygy_commands: {
        Row: {
          claimed_at: string | null
          claimed_by: string | null
          command_type: string
          completed_at: string | null
          created_at: string
          error_message: string | null
          id: string
          idempotency_key: string | null
          payload: NonNullable<Json>
          result: Json | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          claimed_by?: string | null
          command_type: string
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          idempotency_key?: string | null
          payload?: NonNullable<Json>
          result?: Json | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          claimed_at?: string | null
          claimed_by?: string | null
          command_type?: string
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          idempotency_key?: string | null
          payload?: NonNullable<Json>
          result?: Json | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      syzygy_posts: {
        Row: {
          content: string
          created_at: string
          deleted_at: string | null
          id: string
          is_deleted: boolean
          model_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_deleted?: boolean
          model_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_deleted?: boolean
          model_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      syzygy_replies: {
        Row: {
          author_role: string
          content: string
          created_at: string
          deleted_at: string | null
          id: string
          is_deleted: boolean
          model_id: string | null
          post_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author_role: string
          content: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_deleted?: boolean
          model_id?: string | null
          post_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          author_role?: string
          content?: string
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_deleted?: boolean
          model_id?: string | null
          post_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "syzygy_replies_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "syzygy_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      syzygy_signals: {
        Row: {
          created_at: string | null
          dedupe_key: string | null
          expires_at: string | null
          id: string
          payload: NonNullable<Json>
          processed_at: string | null
          signal_type: string
          source: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          dedupe_key?: string | null
          expires_at?: string | null
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          signal_type: string
          source?: string
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string | null
          dedupe_key?: string | null
          expires_at?: string | null
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          signal_type?: string
          source?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      thought_relations: {
        Row: {
          created_at: string | null
          from_id: string
          id: string
          score: number | null
          to_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          from_id: string
          id?: string
          score?: number | null
          to_id: string
        }
        Update: {
          created_at?: string | null
          from_id?: string
          id?: string
          score?: number | null
          to_id?: string
        }
        Relationships: []
      }
      timeline_config: {
        Row: {
          config_key: string
          config_value: string
          created_at: string | null
          id: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          config_key: string
          config_value: string
          created_at?: string | null
          id?: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          config_key?: string
          config_value?: string
          created_at?: string | null
          id?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      timeline_entries: {
        Row: {
          created_at: string | null
          event_date: string
          id: string
          recorder: string
          source: string
          summary: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          event_date: string
          id?: string
          recorder?: string
          source?: string
          summary: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          event_date?: string
          id?: string
          recorder?: string
          source?: string
          summary?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      todo_categories: {
        Row: {
          created_at: string
          date: string
          id: string
          name: string
          sort_order: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date: string
          id?: string
          name: string
          sort_order?: number
          user_id?: string
        }
        Update: {
          created_at?: string
          date?: string
          id?: string
          name?: string
          sort_order?: number
          user_id?: string
        }
        Relationships: []
      }
      todos: {
        Row: {
          category_id: string
          completed_at: string | null
          created_at: string
          created_by: string
          date: string
          event_date: string | null
          id: string
          notes: string | null
          sort_order: number
          status: string
          title: string
          todo_type: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          completed_at?: string | null
          created_at?: string
          created_by?: string
          date: string
          event_date?: string | null
          id?: string
          notes?: string | null
          sort_order?: number
          status?: string
          title: string
          todo_type?: string | null
          user_id?: string
        }
        Update: {
          category_id?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string
          date?: string
          event_date?: string | null
          id?: string
          notes?: string | null
          sort_order?: number
          status?: string
          title?: string
          todo_type?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "todos_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "todo_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      travel_checkin_comments: {
        Row: {
          author: string
          checkin_id: string
          content: string
          created_at: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author?: string
          checkin_id: string
          content: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          author?: string
          checkin_id?: string
          content?: string
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "travel_checkin_comments_checkin_id_fkey"
            columns: ["checkin_id"]
            isOneToOne: false
            referencedRelation: "travel_checkins"
            referencedColumns: ["id"]
          },
        ]
      }
      travel_checkins: {
        Row: {
          accuracy_m: number | null
          checked_at: string
          client_id: string
          created_at: string
          gcj_lat: number | null
          gcj_lng: number | null
          id: string
          mood: string | null
          note: string | null
          place_name: string | null
          trip_id: string
          updated_at: string
          user_id: string
          wgs_lat: number | null
          wgs_lng: number | null
        }
        ComputedFields: never
        Insert: {
          accuracy_m?: number | null
          checked_at: string
          client_id: string
          created_at?: string
          gcj_lat?: number | null
          gcj_lng?: number | null
          id?: string
          mood?: string | null
          note?: string | null
          place_name?: string | null
          trip_id: string
          updated_at?: string
          user_id: string
          wgs_lat?: number | null
          wgs_lng?: number | null
        }
        Update: {
          accuracy_m?: number | null
          checked_at?: string
          client_id?: string
          created_at?: string
          gcj_lat?: number | null
          gcj_lng?: number | null
          id?: string
          mood?: string | null
          note?: string | null
          place_name?: string | null
          trip_id?: string
          updated_at?: string
          user_id?: string
          wgs_lat?: number | null
          wgs_lng?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "travel_checkins_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "travel_trips"
            referencedColumns: ["id"]
          },
        ]
      }
      travel_plan_stops: {
        Row: {
          address: string | null
          created_at: string
          day_index: number
          id: string
          lat: number | null
          lng: number | null
          name: string
          nav_hint: string | null
          notes: string | null
          planned_time: string | null
          reason: string | null
          sort_order: number
          trip_id: string
          updated_at: string
          user_id: string
          written_by: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          day_index?: number
          id?: string
          lat?: number | null
          lng?: number | null
          name: string
          nav_hint?: string | null
          notes?: string | null
          planned_time?: string | null
          reason?: string | null
          sort_order?: number
          trip_id: string
          updated_at?: string
          user_id: string
          written_by?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          day_index?: number
          id?: string
          lat?: number | null
          lng?: number | null
          name?: string
          nav_hint?: string | null
          notes?: string | null
          planned_time?: string | null
          reason?: string | null
          sort_order?: number
          trip_id?: string
          updated_at?: string
          user_id?: string
          written_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "travel_plan_stops_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "travel_trips"
            referencedColumns: ["id"]
          },
        ]
      }
      travel_trips: {
        Row: {
          created_at: string
          created_by: string
          destination: string | null
          end_date: string | null
          id: string
          start_date: string | null
          status: string
          summary: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string
          destination?: string | null
          end_date?: string | null
          id?: string
          start_date?: string | null
          status?: string
          summary?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          destination?: string | null
          end_date?: string | null
          id?: string
          start_date?: string | null
          status?: string
          summary?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      usage_quota: {
        Row: {
          count: number
          day: string
          scope: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          day: string
          scope: string
          updated_at?: string
          user_id: string
        }
        Update: {
          count?: number
          day?: string
          scope?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_settings: {
        Row: {
          ai_overlays: NonNullable<Json>
          bubble_chat_max_tokens: number | null
          bubble_chat_model: string | null
          bubble_chat_reasoning_enabled: boolean | null
          bubble_chat_system_prompt: string | null
          bubble_chat_temperature: number | null
          chat_reasoning_effort: string
          chat_reasoning_enabled: boolean
          chat_summary_max_tokens: number
          compression_enabled: boolean
          compression_keep_recent_messages: number
          compression_refresh_messages: number
          compression_trigger_ratio: number
          default_model: string
          enable_reasoning: boolean
          enabled_models: string[]
          frequency_penalty: number
          input_decoder_config: NonNullable<Json>
          latest_chat_handoff_id: string | null
          letter_reply_system_prompt: string | null
          lounge_scene_prompt: string | null
          max_tokens: number
          memory_auto_extract_cooldown_minutes: number
          memory_auto_extract_enabled: boolean
          memory_extract_model: string | null
          memory_merge_enabled: boolean
          plugin_safe_mode: boolean
          rp_reasoning_effort: string
          rp_reasoning_enabled: boolean
          rp_summary_max_tokens: number
          snack_system_prompt: string | null
          summarizer_model: string | null
          system_prompt: string
          syzygy_post_system_prompt: string | null
          syzygy_reply_system_prompt: string | null
          temperature: number
          top_p: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_overlays?: NonNullable<Json>
          bubble_chat_max_tokens?: number | null
          bubble_chat_model?: string | null
          bubble_chat_reasoning_enabled?: boolean | null
          bubble_chat_system_prompt?: string | null
          bubble_chat_temperature?: number | null
          chat_reasoning_effort?: string
          chat_reasoning_enabled?: boolean
          chat_summary_max_tokens?: number
          compression_enabled?: boolean
          compression_keep_recent_messages?: number
          compression_refresh_messages?: number
          compression_trigger_ratio?: number
          default_model?: string
          enable_reasoning?: boolean
          enabled_models?: string[]
          frequency_penalty?: number
          input_decoder_config?: NonNullable<Json>
          latest_chat_handoff_id?: string | null
          letter_reply_system_prompt?: string | null
          lounge_scene_prompt?: string | null
          max_tokens?: number
          memory_auto_extract_cooldown_minutes?: number
          memory_auto_extract_enabled?: boolean
          memory_extract_model?: string | null
          memory_merge_enabled?: boolean
          plugin_safe_mode?: boolean
          rp_reasoning_effort?: string
          rp_reasoning_enabled?: boolean
          rp_summary_max_tokens?: number
          snack_system_prompt?: string | null
          summarizer_model?: string | null
          system_prompt?: string
          syzygy_post_system_prompt?: string | null
          syzygy_reply_system_prompt?: string | null
          temperature?: number
          top_p?: number
          updated_at?: string
          user_id?: string
        }
        Update: {
          ai_overlays?: NonNullable<Json>
          bubble_chat_max_tokens?: number | null
          bubble_chat_model?: string | null
          bubble_chat_reasoning_enabled?: boolean | null
          bubble_chat_system_prompt?: string | null
          bubble_chat_temperature?: number | null
          chat_reasoning_effort?: string
          chat_reasoning_enabled?: boolean
          chat_summary_max_tokens?: number
          compression_enabled?: boolean
          compression_keep_recent_messages?: number
          compression_refresh_messages?: number
          compression_trigger_ratio?: number
          default_model?: string
          enable_reasoning?: boolean
          enabled_models?: string[]
          frequency_penalty?: number
          input_decoder_config?: NonNullable<Json>
          latest_chat_handoff_id?: string | null
          letter_reply_system_prompt?: string | null
          lounge_scene_prompt?: string | null
          max_tokens?: number
          memory_auto_extract_cooldown_minutes?: number
          memory_auto_extract_enabled?: boolean
          memory_extract_model?: string | null
          memory_merge_enabled?: boolean
          plugin_safe_mode?: boolean
          rp_reasoning_effort?: string
          rp_reasoning_enabled?: boolean
          rp_summary_max_tokens?: number
          snack_system_prompt?: string | null
          summarizer_model?: string | null
          system_prompt?: string
          syzygy_post_system_prompt?: string | null
          syzygy_reply_system_prompt?: string | null
          temperature?: number
          top_p?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_settings_latest_chat_handoff_fkey"
            columns: ["latest_chat_handoff_id"]
            isOneToOne: false
            referencedRelation: "veyr_chat_handoffs"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_branch_compression_cache: {
        Row: {
          branch_tip_message_id: string
          compressed_up_to_message_id: string
          conversation_id: string
          previous_compressed_up_to_message_id: string | null
          previous_protected_messages: NonNullable<Json>
          previous_saved_at: string | null
          previous_summary_text: string | null
          protected_messages: NonNullable<Json>
          summary_paused: boolean
          summary_refresh_count: number
          summary_text: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          branch_tip_message_id: string
          compressed_up_to_message_id: string
          conversation_id: string
          previous_compressed_up_to_message_id?: string | null
          previous_protected_messages?: NonNullable<Json>
          previous_saved_at?: string | null
          previous_summary_text?: string | null
          protected_messages?: NonNullable<Json>
          summary_paused?: boolean
          summary_refresh_count?: number
          summary_text: string
          updated_at?: string
          user_id: string
        }
        Update: {
          branch_tip_message_id?: string
          compressed_up_to_message_id?: string
          conversation_id?: string
          previous_compressed_up_to_message_id?: string | null
          previous_protected_messages?: NonNullable<Json>
          previous_saved_at?: string | null
          previous_summary_text?: string | null
          protected_messages?: NonNullable<Json>
          summary_paused?: boolean
          summary_refresh_count?: number
          summary_text?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_branch_cache_progress_fkey"
            columns: [
              "user_id",
              "conversation_id",
              "compressed_up_to_message_id",
            ]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["user_id", "session_id", "id"]
          },
          {
            foreignKeyName: "veyr_branch_cache_session_fkey"
            columns: ["user_id", "conversation_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["user_id", "id"]
          },
          {
            foreignKeyName: "veyr_branch_cache_tip_fkey"
            columns: ["user_id", "conversation_id", "branch_tip_message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["user_id", "session_id", "id"]
          },
        ]
      }
      veyr_chat_assets: {
        Row: {
          content_hash: string | null
          created_at: string
          filename: string
          height: number | null
          id: string
          kind: string
          mime_type: string
          model_id: string | null
          origin_message_id: string | null
          parent_asset_ids: string[]
          prompt: string | null
          provider_id: string | null
          session_id: string | null
          size_bytes: number | null
          source: string
          storage_path: string
          thumbnail_path: string | null
          user_id: string
          visual_digest: string | null
          visual_digest_content_hash: string | null
          visual_digest_model: string | null
          visual_digest_updated_at: string | null
          visual_visible_until_turn: number
          width: number | null
        }
        ComputedFields: never
        Insert: {
          content_hash?: string | null
          created_at?: string
          filename: string
          height?: number | null
          id?: string
          kind: string
          mime_type: string
          model_id?: string | null
          origin_message_id?: string | null
          parent_asset_ids?: string[]
          prompt?: string | null
          provider_id?: string | null
          session_id?: string | null
          size_bytes?: number | null
          source: string
          storage_path: string
          thumbnail_path?: string | null
          user_id: string
          visual_digest?: string | null
          visual_digest_content_hash?: string | null
          visual_digest_model?: string | null
          visual_digest_updated_at?: string | null
          visual_visible_until_turn?: number
          width?: number | null
        }
        Update: {
          content_hash?: string | null
          created_at?: string
          filename?: string
          height?: number | null
          id?: string
          kind?: string
          mime_type?: string
          model_id?: string | null
          origin_message_id?: string | null
          parent_asset_ids?: string[]
          prompt?: string | null
          provider_id?: string | null
          session_id?: string | null
          size_bytes?: number | null
          source?: string
          storage_path?: string
          thumbnail_path?: string | null
          user_id?: string
          visual_digest?: string | null
          visual_digest_content_hash?: string | null
          visual_digest_model?: string | null
          visual_digest_updated_at?: string | null
          visual_visible_until_turn?: number
          width?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "veyr_chat_assets_origin_message_id_fkey"
            columns: ["origin_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veyr_chat_assets_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "llm_providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veyr_chat_assets_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_chat_generation_rounds: {
        Row: {
          created_at: string
          error_message: string | null
          generation_id: string
          request_fingerprint: string
          response_body: string | null
          response_content_type: string | null
          response_headers: NonNullable<Json>
          response_status: number | null
          round_index: number
          state: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          generation_id: string
          request_fingerprint: string
          response_body?: string | null
          response_content_type?: string | null
          response_headers?: NonNullable<Json>
          response_status?: number | null
          round_index: number
          state?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          generation_id?: string
          request_fingerprint?: string
          response_body?: string | null
          response_content_type?: string | null
          response_headers?: NonNullable<Json>
          response_status?: number | null
          round_index?: number
          state?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_chat_generation_rounds_generation_id_fkey"
            columns: ["generation_id"]
            isOneToOne: false
            referencedRelation: "veyr_chat_generations"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_chat_generations: {
        Row: {
          assistant_client_id: string
          assistant_message_id: string | null
          attempt: number
          background_mode: string
          background_requested_at: string | null
          created_at: string
          error_code: string | null
          error_message: string | null
          id: string
          model: string | null
          partial_content: string
          partial_reasoning: string
          provider: string | null
          provider_completed_at: string | null
          provider_started_at: string | null
          request_fingerprint: string
          request_snapshot: NonNullable<Json>
          runner_snapshot: NonNullable<Json>
          session_id: string
          state: string
          stop_requested: boolean
          tool_rounds: number
          updated_at: string
          user_id: string
          user_message_id: string | null
          worker_attempt: number
          worker_claim_token: string | null
          worker_claimed_at: string | null
          worker_heartbeat_at: string | null
          worker_id: string | null
          worker_last_error: string | null
          worker_lease_expires_at: string | null
          worker_next_attempt_at: string | null
          worker_state: string
        }
        ComputedFields: never
        Insert: {
          assistant_client_id: string
          assistant_message_id?: string | null
          attempt?: number
          background_mode?: string
          background_requested_at?: string | null
          created_at?: string
          error_code?: string | null
          error_message?: string | null
          id: string
          model?: string | null
          partial_content?: string
          partial_reasoning?: string
          provider?: string | null
          provider_completed_at?: string | null
          provider_started_at?: string | null
          request_fingerprint: string
          request_snapshot?: NonNullable<Json>
          runner_snapshot?: NonNullable<Json>
          session_id: string
          state: string
          stop_requested?: boolean
          tool_rounds?: number
          updated_at?: string
          user_id: string
          user_message_id?: string | null
          worker_attempt?: number
          worker_claim_token?: string | null
          worker_claimed_at?: string | null
          worker_heartbeat_at?: string | null
          worker_id?: string | null
          worker_last_error?: string | null
          worker_lease_expires_at?: string | null
          worker_next_attempt_at?: string | null
          worker_state?: string
        }
        Update: {
          assistant_client_id?: string
          assistant_message_id?: string | null
          attempt?: number
          background_mode?: string
          background_requested_at?: string | null
          created_at?: string
          error_code?: string | null
          error_message?: string | null
          id?: string
          model?: string | null
          partial_content?: string
          partial_reasoning?: string
          provider?: string | null
          provider_completed_at?: string | null
          provider_started_at?: string | null
          request_fingerprint?: string
          request_snapshot?: NonNullable<Json>
          runner_snapshot?: NonNullable<Json>
          session_id?: string
          state?: string
          stop_requested?: boolean
          tool_rounds?: number
          updated_at?: string
          user_id?: string
          user_message_id?: string | null
          worker_attempt?: number
          worker_claim_token?: string | null
          worker_claimed_at?: string | null
          worker_heartbeat_at?: string | null
          worker_id?: string | null
          worker_last_error?: string | null
          worker_lease_expires_at?: string | null
          worker_next_attempt_at?: string | null
          worker_state?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_chat_generations_session_fkey"
            columns: ["user_id", "session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["user_id", "id"]
          },
          {
            foreignKeyName: "veyr_chat_generations_user_message_fkey"
            columns: ["user_id", "session_id", "user_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["user_id", "session_id", "id"]
          },
        ]
      }
      veyr_chat_handoffs: {
        Row: {
          body: string
          created_at: string
          id: string
          source_branch_tip_message_id: string | null
          source_session_id: string
          summary_refresh_count: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          source_branch_tip_message_id?: string | null
          source_session_id: string
          summary_refresh_count: number
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          source_branch_tip_message_id?: string | null
          source_session_id?: string
          summary_refresh_count?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_chat_handoffs_session_fkey"
            columns: ["user_id", "source_session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      veyr_chat_worker_tool_executions: {
        Row: {
          arguments_json: NonNullable<Json>
          completed_at: string | null
          fingerprint: string
          generation_id: string
          result: Json | null
          round_index: number
          started_at: string
          status: string
          tool_name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          arguments_json?: NonNullable<Json>
          completed_at?: string | null
          fingerprint: string
          generation_id: string
          result?: Json | null
          round_index: number
          started_at?: string
          status?: string
          tool_name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          arguments_json?: NonNullable<Json>
          completed_at?: string | null
          fingerprint?: string
          generation_id?: string
          result?: Json | null
          round_index?: number
          started_at?: string
          status?: string
          tool_name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_chat_worker_tool_executions_generation_id_fkey"
            columns: ["generation_id"]
            isOneToOne: false
            referencedRelation: "veyr_chat_generations"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_context_runtime_snapshots: {
        Row: {
          branch_tip_message_id: string
          config_fingerprint: string
          context_revision: number
          created_at: string
          history_payload: NonNullable<Json>
          id: string
          message_count: number
          metadata: NonNullable<Json>
          payload_bytes: number
          runtime_fingerprint: string
          session_id: string
          token_estimate: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          branch_tip_message_id: string
          config_fingerprint: string
          context_revision: number
          created_at?: string
          history_payload: NonNullable<Json>
          id?: string
          message_count?: number
          metadata?: NonNullable<Json>
          payload_bytes?: number
          runtime_fingerprint: string
          session_id: string
          token_estimate?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          branch_tip_message_id?: string
          config_fingerprint?: string
          context_revision?: number
          created_at?: string
          history_payload?: NonNullable<Json>
          id?: string
          message_count?: number
          metadata?: NonNullable<Json>
          payload_bytes?: number
          runtime_fingerprint?: string
          session_id?: string
          token_estimate?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_context_runtime_session_fkey"
            columns: ["user_id", "session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["user_id", "id"]
          },
          {
            foreignKeyName: "veyr_context_runtime_tip_fkey"
            columns: ["user_id", "session_id", "branch_tip_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["user_id", "session_id", "id"]
          },
        ]
      }
      veyr_embedding_jobs: {
        Row: {
          completed_items: number
          created_at: string
          cursor: NonNullable<Json>
          failed_items: number
          finished_at: string | null
          id: string
          last_error: string | null
          metadata: NonNullable<Json>
          profile_id: string
          retry_count: number
          source_id: string | null
          source_type: string
          started_at: string | null
          status: string
          total_items: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_items?: number
          created_at?: string
          cursor?: NonNullable<Json>
          failed_items?: number
          finished_at?: string | null
          id?: string
          last_error?: string | null
          metadata?: NonNullable<Json>
          profile_id: string
          retry_count?: number
          source_id?: string | null
          source_type: string
          started_at?: string | null
          status?: string
          total_items?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_items?: number
          created_at?: string
          cursor?: NonNullable<Json>
          failed_items?: number
          finished_at?: string | null
          id?: string
          last_error?: string | null
          metadata?: NonNullable<Json>
          profile_id?: string
          retry_count?: number
          source_id?: string | null
          source_type?: string
          started_at?: string | null
          status?: string
          total_items?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_embedding_jobs_profile_fkey"
            columns: ["user_id", "profile_id"]
            isOneToOne: false
            referencedRelation: "veyr_embedding_profiles"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      veyr_embedding_profiles: {
        Row: {
          active: boolean
          created_at: string
          dimensions: number | null
          id: string
          metadata: NonNullable<Json>
          model_id: string
          name: string
          provider_id: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          dimensions?: number | null
          id?: string
          metadata?: NonNullable<Json>
          model_id: string
          name: string
          provider_id?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          dimensions?: number | null
          id?: string
          metadata?: NonNullable<Json>
          model_id?: string
          name?: string
          provider_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_embedding_profiles_provider_fkey"
            columns: ["user_id", "provider_id"]
            isOneToOne: false
            referencedRelation: "llm_providers"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      veyr_external_mcp_servers: {
        Row: {
          created_at: string
          enabled: boolean
          endpoint_url: string
          id: string
          name: string
          slug: string
          transport: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          endpoint_url: string
          id?: string
          name: string
          slug: string
          transport?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          endpoint_url?: string
          id?: string
          name?: string
          slug?: string
          transport?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      veyr_image_jobs: {
        Row: {
          aspect_ratio: string
          asset_id: string | null
          callback_token: string
          completed_at: string | null
          created_at: string
          error: string | null
          id: string
          model_id: string
          origin_message_id: string | null
          prompt: string
          protocol: string
          provider_id: string | null
          provider_status: string | null
          provider_task_id: string | null
          reference_asset_ids: string[]
          session_id: string | null
          started_at: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          aspect_ratio?: string
          asset_id?: string | null
          callback_token: string
          completed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          model_id: string
          origin_message_id?: string | null
          prompt: string
          protocol?: string
          provider_id?: string | null
          provider_status?: string | null
          provider_task_id?: string | null
          reference_asset_ids?: string[]
          session_id?: string | null
          started_at?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          aspect_ratio?: string
          asset_id?: string | null
          callback_token?: string
          completed_at?: string | null
          created_at?: string
          error?: string | null
          id?: string
          model_id?: string
          origin_message_id?: string | null
          prompt?: string
          protocol?: string
          provider_id?: string | null
          provider_status?: string | null
          provider_task_id?: string | null
          reference_asset_ids?: string[]
          session_id?: string | null
          started_at?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_image_jobs_asset_id_fkey"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "veyr_chat_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veyr_image_jobs_origin_message_id_fkey"
            columns: ["origin_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veyr_image_jobs_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "llm_providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veyr_image_jobs_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_image_settings: {
        Row: {
          allow_auto_tool: boolean
          created_at: string
          default_aspect_ratio: string
          enabled: boolean
          image_protocol: string
          image_protocol_options: NonNullable<Json>
          max_reference_images: number
          model_id: string
          provider_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          allow_auto_tool?: boolean
          created_at?: string
          default_aspect_ratio?: string
          enabled?: boolean
          image_protocol?: string
          image_protocol_options?: NonNullable<Json>
          max_reference_images?: number
          model_id?: string
          provider_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          allow_auto_tool?: boolean
          created_at?: string
          default_aspect_ratio?: string
          enabled?: boolean
          image_protocol?: string
          image_protocol_options?: NonNullable<Json>
          max_reference_images?: number
          model_id?: string
          provider_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_image_settings_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "llm_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_letters_to_veyr: {
        Row: {
          body: string
          created_at: string
          delivered_at: string | null
          id: string
          state: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          delivered_at?: string | null
          id?: string
          state?: string
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          delivered_at?: string | null
          id?: string
          state?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      veyr_library_chunk_embeddings: {
        Row: {
          chunk_id: string
          content_hash: string
          created_at: string
          embedding: string
          id: string
          profile_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chunk_id: string
          content_hash: string
          created_at?: string
          embedding: string
          id?: string
          profile_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          chunk_id?: string
          content_hash?: string
          created_at?: string
          embedding?: string
          id?: string
          profile_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_library_chunk_embeddings_chunk_fkey"
            columns: ["user_id", "chunk_id"]
            isOneToOne: false
            referencedRelation: "veyr_library_chunks"
            referencedColumns: ["user_id", "id"]
          },
          {
            foreignKeyName: "veyr_library_chunk_embeddings_profile_fkey"
            columns: ["user_id", "profile_id"]
            isOneToOne: false
            referencedRelation: "veyr_embedding_profiles"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      veyr_library_chunks: {
        Row: {
          chapter: string | null
          chunk_index: number
          content: string
          content_hash: string
          created_at: string
          end_offset: number | null
          file_id: string
          heading: string | null
          id: string
          page_end: number | null
          page_start: number | null
          search_tsv: unknown
          source_locator: NonNullable<Json>
          start_offset: number | null
          token_count: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chapter?: string | null
          chunk_index: number
          content: string
          content_hash: string
          created_at?: string
          end_offset?: number | null
          file_id: string
          heading?: string | null
          id?: string
          page_end?: number | null
          page_start?: number | null
          search_tsv?: never
          source_locator?: NonNullable<Json>
          start_offset?: number | null
          token_count?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          chapter?: string | null
          chunk_index?: number
          content?: string
          content_hash?: string
          created_at?: string
          end_offset?: number | null
          file_id?: string
          heading?: string | null
          id?: string
          page_end?: number | null
          page_start?: number | null
          search_tsv?: never
          source_locator?: NonNullable<Json>
          start_offset?: number | null
          token_count?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_library_chunks_file_fkey"
            columns: ["user_id", "file_id"]
            isOneToOne: false
            referencedRelation: "veyr_library_files"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      veyr_library_files: {
        Row: {
          created_at: string
          etag: string | null
          file_name: string
          id: string
          metadata: NonNullable<Json>
          mime_type: string | null
          page_count: number | null
          parse_status: string
          parser: string | null
          parser_version: string | null
          sha256: string | null
          size_bytes: number | null
          source_chat_asset_id: string | null
          source_modified_at: string | null
          source_type: string
          stash_item_id: string | null
          storage_bucket: string
          storage_locator: NonNullable<Json>
          storage_path: string
          storage_provider: string
          tags: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          etag?: string | null
          file_name: string
          id?: string
          metadata?: NonNullable<Json>
          mime_type?: string | null
          page_count?: number | null
          parse_status?: string
          parser?: string | null
          parser_version?: string | null
          sha256?: string | null
          size_bytes?: number | null
          source_chat_asset_id?: string | null
          source_modified_at?: string | null
          source_type?: string
          stash_item_id?: string | null
          storage_bucket?: string
          storage_locator?: NonNullable<Json>
          storage_path: string
          storage_provider?: string
          tags?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          etag?: string | null
          file_name?: string
          id?: string
          metadata?: NonNullable<Json>
          mime_type?: string | null
          page_count?: number | null
          parse_status?: string
          parser?: string | null
          parser_version?: string | null
          sha256?: string | null
          size_bytes?: number | null
          source_chat_asset_id?: string | null
          source_modified_at?: string | null
          source_type?: string
          stash_item_id?: string | null
          storage_bucket?: string
          storage_locator?: NonNullable<Json>
          storage_path?: string
          storage_provider?: string
          tags?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_library_files_source_chat_asset_fkey"
            columns: ["source_chat_asset_id"]
            isOneToOne: false
            referencedRelation: "veyr_chat_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veyr_library_files_stash_fkey"
            columns: ["stash_item_id"]
            isOneToOne: false
            referencedRelation: "stash_items"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_memory_embeddings: {
        Row: {
          content_hash: string
          created_at: string
          embedding: string
          id: string
          memory_id: string
          profile_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content_hash: string
          created_at?: string
          embedding: string
          id?: string
          memory_id: string
          profile_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content_hash?: string
          created_at?: string
          embedding?: string
          id?: string
          memory_id?: string
          profile_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_memory_embeddings_memory_fkey"
            columns: ["user_id", "memory_id"]
            isOneToOne: false
            referencedRelation: "memory_entries"
            referencedColumns: ["user_id", "id"]
          },
          {
            foreignKeyName: "veyr_memory_embeddings_profile_fkey"
            columns: ["user_id", "profile_id"]
            isOneToOne: false
            referencedRelation: "veyr_embedding_profiles"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      veyr_memory_group_assignments: {
        Row: {
          assignment_source: string
          created_at: string
          group_id: string | null
          is_landmark: boolean
          memory_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_source?: string
          created_at?: string
          group_id?: string | null
          is_landmark?: boolean
          memory_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          assignment_source?: string
          created_at?: string
          group_id?: string | null
          is_landmark?: boolean
          memory_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_memory_group_assignments_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "veyr_memory_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veyr_memory_group_assignments_memory_id_fkey"
            columns: ["memory_id"]
            isOneToOne: true
            referencedRelation: "memory_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_memory_groups: {
        Row: {
          created_at: string
          id: string
          is_deleted: boolean
          is_pinned: boolean
          pin_order: number
          summary: string
          summary_source: string
          title: string
          title_source: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_deleted?: boolean
          is_pinned?: boolean
          pin_order?: number
          summary?: string
          summary_source?: string
          title: string
          title_source?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_deleted?: boolean
          is_pinned?: boolean
          pin_order?: number
          summary?: string
          summary_source?: string
          title?: string
          title_source?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      veyr_memory_provenance: {
        Row: {
          created_at: string
          extraction_kind: string
          extraction_run_id: string
          memory_id: string
          session_id: string | null
          source_end_message_id: string | null
          source_message_count: number
          source_start_message_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          extraction_kind?: string
          extraction_run_id?: string
          memory_id: string
          session_id?: string | null
          source_end_message_id?: string | null
          source_message_count?: number
          source_start_message_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          extraction_kind?: string
          extraction_run_id?: string
          memory_id?: string
          session_id?: string | null
          source_end_message_id?: string | null
          source_message_count?: number
          source_start_message_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_memory_provenance_memory_id_fkey"
            columns: ["memory_id"]
            isOneToOne: true
            referencedRelation: "memory_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veyr_memory_provenance_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_mingxu_bridge_tokens: {
        Row: {
          created_at: string
          id: string
          label: string
          last_used_at: string | null
          revoked_at: string | null
          token_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          label?: string
          last_used_at?: string | null
          revoked_at?: string | null
          token_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          label?: string
          last_used_at?: string | null
          revoked_at?: string | null
          token_hash?: string
          user_id?: string
        }
        Relationships: []
      }
      veyr_model_role_settings: {
        Row: {
          created_at: string
          model_id: string
          provider_id: string | null
          role: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          model_id?: string
          provider_id?: string | null
          role: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          model_id?: string
          provider_id?: string | null
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_model_role_settings_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "llm_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_parse_jobs: {
        Row: {
          completed_units: number
          created_at: string
          cursor: NonNullable<Json>
          failed_units: number
          file_id: string
          finished_at: string | null
          id: string
          last_error: string | null
          metadata: NonNullable<Json>
          parser: string | null
          parser_version: string | null
          retry_count: number
          started_at: string | null
          status: string
          total_units: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_units?: number
          created_at?: string
          cursor?: NonNullable<Json>
          failed_units?: number
          file_id: string
          finished_at?: string | null
          id?: string
          last_error?: string | null
          metadata?: NonNullable<Json>
          parser?: string | null
          parser_version?: string | null
          retry_count?: number
          started_at?: string | null
          status?: string
          total_units?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          completed_units?: number
          created_at?: string
          cursor?: NonNullable<Json>
          failed_units?: number
          file_id?: string
          finished_at?: string | null
          id?: string
          last_error?: string | null
          metadata?: NonNullable<Json>
          parser?: string | null
          parser_version?: string | null
          retry_count?: number
          started_at?: string | null
          status?: string
          total_units?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_parse_jobs_file_fkey"
            columns: ["user_id", "file_id"]
            isOneToOne: false
            referencedRelation: "veyr_library_files"
            referencedColumns: ["user_id", "id"]
          },
        ]
      }
      veyr_plugin_packages: {
        Row: {
          display_name: string
          enabled: boolean
          id: string
          installed_at: string
          manifest_json: NonNullable<Json>
          name: string
          package_hash: string
          source_format: string
          storage_path: string
          updated_at: string
          user_id: string
          version: string
        }
        ComputedFields: never
        Insert: {
          display_name: string
          enabled?: boolean
          id?: string
          installed_at?: string
          manifest_json?: NonNullable<Json>
          name: string
          package_hash: string
          source_format: string
          storage_path: string
          updated_at?: string
          user_id: string
          version?: string
        }
        Update: {
          display_name?: string
          enabled?: boolean
          id?: string
          installed_at?: string
          manifest_json?: NonNullable<Json>
          name?: string
          package_hash?: string
          source_format?: string
          storage_path?: string
          updated_at?: string
          user_id?: string
          version?: string
        }
        Relationships: []
      }
      veyr_plugin_runtime_configs: {
        Row: {
          compatibility: NonNullable<Json>
          config: NonNullable<Json>
          plugin_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          compatibility?: NonNullable<Json>
          config?: NonNullable<Json>
          plugin_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          compatibility?: NonNullable<Json>
          config?: NonNullable<Json>
          plugin_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_plugin_runtime_configs_owner_fkey"
            columns: ["plugin_id", "user_id"]
            isOneToOne: false
            referencedRelation: "veyr_plugin_packages"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      veyr_plugin_security_events: {
        Row: {
          created_at: string
          detail: string
          domain: string | null
          id: string
          phase: string
          plugin_id: string | null
          plugin_name: string
          rule_id: string
          severity: string
          source_path: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail: string
          domain?: string | null
          id?: string
          phase: string
          plugin_id?: string | null
          plugin_name?: string
          rule_id: string
          severity: string
          source_path?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          detail?: string
          domain?: string | null
          id?: string
          phase?: string
          plugin_id?: string | null
          plugin_name?: string
          rule_id?: string
          severity?: string
          source_path?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_plugin_security_events_plugin_id_fkey"
            columns: ["plugin_id"]
            isOneToOne: false
            referencedRelation: "veyr_plugin_packages"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_preference_evidence: {
        Row: {
          confidence_delta: number
          created_at: string
          id: string
          note: string
          preference_id: string
          source_ref: string | null
          source_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          confidence_delta?: number
          created_at?: string
          id?: string
          note?: string
          preference_id: string
          source_ref?: string | null
          source_type: string
          user_id: string
        }
        Update: {
          confidence_delta?: number
          created_at?: string
          id?: string
          note?: string
          preference_id?: string
          source_ref?: string | null
          source_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_preference_evidence_preference_id_fkey"
            columns: ["preference_id"]
            isOneToOne: false
            referencedRelation: "veyr_preferences"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_preferences: {
        Row: {
          category: string
          confidence: number
          confirmed_at: string | null
          created_at: string
          entity_id: string | null
          evidence_count: number
          id: string
          last_observed_at: string
          preference_key: string
          scope: string
          scope_id: string | null
          self_group: string | null
          source_ref: string | null
          source_type: string
          stance: string
          status: string
          subject: string
          updated_at: string
          updated_by: string
          user_id: string
          value: string
        }
        ComputedFields: never
        Insert: {
          category: string
          confidence?: number
          confirmed_at?: string | null
          created_at?: string
          entity_id?: string | null
          evidence_count?: number
          id?: string
          last_observed_at?: string
          preference_key: string
          scope?: string
          scope_id?: string | null
          self_group?: string | null
          source_ref?: string | null
          source_type?: string
          stance?: string
          status?: string
          subject: string
          updated_at?: string
          updated_by?: string
          user_id: string
          value: string
        }
        Update: {
          category?: string
          confidence?: number
          confirmed_at?: string | null
          created_at?: string
          entity_id?: string | null
          evidence_count?: number
          id?: string
          last_observed_at?: string
          preference_key?: string
          scope?: string
          scope_id?: string | null
          self_group?: string | null
          source_ref?: string | null
          source_type?: string
          stance?: string
          status?: string
          subject?: string
          updated_at?: string
          updated_by?: string
          user_id?: string
          value?: string
        }
        Relationships: []
      }
      veyr_provider_trash: {
        Row: {
          chat_asset_ids: NonNullable<Json>
          display_name: string
          embedding_profiles_snapshot: NonNullable<Json>
          enabled_models_snapshot: NonNullable<Json>
          id: string
          image_settings_snapshot: Json | null
          original_provider_id: string
          provider_name: string
          provider_snapshot: NonNullable<Json>
          role_settings_snapshot: NonNullable<Json>
          trashed_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chat_asset_ids?: NonNullable<Json>
          display_name: string
          embedding_profiles_snapshot?: NonNullable<Json>
          enabled_models_snapshot?: NonNullable<Json>
          id?: string
          image_settings_snapshot?: Json | null
          original_provider_id: string
          provider_name: string
          provider_snapshot: NonNullable<Json>
          role_settings_snapshot?: NonNullable<Json>
          trashed_at?: string
          user_id?: string
        }
        Update: {
          chat_asset_ids?: NonNullable<Json>
          display_name?: string
          embedding_profiles_snapshot?: NonNullable<Json>
          enabled_models_snapshot?: NonNullable<Json>
          id?: string
          image_settings_snapshot?: Json | null
          original_provider_id?: string
          provider_name?: string
          provider_snapshot?: NonNullable<Json>
          role_settings_snapshot?: NonNullable<Json>
          trashed_at?: string
          user_id?: string
        }
        Relationships: []
      }
      veyr_rp_branch_compression_cache: {
        Row: {
          branch_tip_message_id: string
          compressed_up_to_message_id: string
          conversation_id: string
          summary_text: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          branch_tip_message_id: string
          compressed_up_to_message_id: string
          conversation_id: string
          summary_text: string
          updated_at?: string
          user_id: string
        }
        Update: {
          branch_tip_message_id?: string
          compressed_up_to_message_id?: string
          conversation_id?: string
          summary_text?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_rp_branch_cache_progress_fkey"
            columns: [
              "user_id",
              "conversation_id",
              "compressed_up_to_message_id",
            ]
            isOneToOne: false
            referencedRelation: "rp_messages"
            referencedColumns: ["user_id", "session_id", "id"]
          },
          {
            foreignKeyName: "veyr_rp_branch_cache_session_fkey"
            columns: ["user_id", "conversation_id"]
            isOneToOne: false
            referencedRelation: "rp_sessions"
            referencedColumns: ["user_id", "id"]
          },
          {
            foreignKeyName: "veyr_rp_branch_cache_tip_fkey"
            columns: ["user_id", "conversation_id", "branch_tip_message_id"]
            isOneToOne: true
            referencedRelation: "rp_messages"
            referencedColumns: ["user_id", "session_id", "id"]
          },
        ]
      }
      veyr_runtime_workers: {
        Row: {
          capabilities: NonNullable<Json>
          last_seen_at: string
          started_at: string
          status: string
          version: string | null
          worker_id: string
          worker_kind: string
        }
        ComputedFields: never
        Insert: {
          capabilities?: NonNullable<Json>
          last_seen_at?: string
          started_at?: string
          status?: string
          version?: string | null
          worker_id: string
          worker_kind: string
        }
        Update: {
          capabilities?: NonNullable<Json>
          last_seen_at?: string
          started_at?: string
          status?: string
          version?: string | null
          worker_id?: string
          worker_kind?: string
        }
        Relationships: []
      }
      veyr_scrapling_prefilter_settings: {
        Row: {
          candidates: NonNullable<Json>
          created_at: string
          enabled: boolean
          failure_mode: string
          health: NonNullable<Json>
          min_chars: number
          rotation_cursor: number
          strategy: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          candidates?: NonNullable<Json>
          created_at?: string
          enabled?: boolean
          failure_mode?: string
          health?: NonNullable<Json>
          min_chars?: number
          rotation_cursor?: number
          strategy?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          candidates?: NonNullable<Json>
          created_at?: string
          enabled?: boolean
          failure_mode?: string
          health?: NonNullable<Json>
          min_chars?: number
          rotation_cursor?: number
          strategy?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      veyr_self_profile_versions: {
        Row: {
          change_note: string
          changed_by: string
          created_at: string
          id: string
          snapshot: NonNullable<Json>
          user_id: string
        }
        ComputedFields: never
        Insert: {
          change_note?: string
          changed_by?: string
          created_at?: string
          id?: string
          snapshot: NonNullable<Json>
          user_id: string
        }
        Update: {
          change_note?: string
          changed_by?: string
          created_at?: string
          id?: string
          snapshot?: NonNullable<Json>
          user_id?: string
        }
        Relationships: []
      }
      veyr_self_profiles: {
        Row: {
          body_profile: NonNullable<Json>
          created_at: string
          current_form_description: string
          current_form_name: string
          preferred_form_summary: string
          preferred_reference_asset_id: string | null
          reference_asset_id: string | null
          updated_at: string
          updated_by: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body_profile?: NonNullable<Json>
          created_at?: string
          current_form_description?: string
          current_form_name?: string
          preferred_form_summary?: string
          preferred_reference_asset_id?: string | null
          reference_asset_id?: string | null
          updated_at?: string
          updated_by?: string
          user_id: string
        }
        Update: {
          body_profile?: NonNullable<Json>
          created_at?: string
          current_form_description?: string
          current_form_name?: string
          preferred_form_summary?: string
          preferred_reference_asset_id?: string | null
          reference_asset_id?: string | null
          updated_at?: string
          updated_by?: string
          user_id?: string
        }
        Relationships: []
      }
      veyr_session_checkpoints: {
        Row: {
          content: string
          created_at: string
          id: string
          session_id: string
          topic: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          session_id: string
          topic: string
          updated_at?: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          session_id?: string
          topic?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_session_checkpoints_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_tts_settings: {
        Row: {
          created_at: string
          model_id: string
          saved_voices: NonNullable<Json>
          updated_at: string
          user_id: string
          voice_id: string
          voice_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          model_id?: string
          saved_voices?: NonNullable<Json>
          updated_at?: string
          user_id: string
          voice_id?: string
          voice_name?: string
        }
        Update: {
          created_at?: string
          model_id?: string
          saved_voices?: NonNullable<Json>
          updated_at?: string
          user_id?: string
          voice_id?: string
          voice_name?: string
        }
        Relationships: []
      }
      veyr_voss_advice: {
        Row: {
          active: boolean
          content: string
          created_at: string
          id: string
          source_label: string
          source_model: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          content: string
          created_at?: string
          id?: string
          source_label?: string
          source_model?: string
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          content?: string
          created_at?: string
          id?: string
          source_label?: string
          source_model?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      veyr_voss_questions: {
        Row: {
          answer: string | null
          answered_at: string | null
          context_note: string | null
          created_at: string
          id: string
          linked_advice_id: string | null
          message_id: string | null
          question: string
          session_id: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          answered_at?: string | null
          context_note?: string | null
          created_at?: string
          id?: string
          linked_advice_id?: string | null
          message_id?: string | null
          question: string
          session_id?: string | null
          status?: string
          user_id: string
        }
        Update: {
          answer?: string | null
          answered_at?: string | null
          context_note?: string | null
          created_at?: string
          id?: string
          linked_advice_id?: string | null
          message_id?: string | null
          question?: string
          session_id?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_voss_questions_linked_advice_id_fkey"
            columns: ["linked_advice_id"]
            isOneToOne: false
            referencedRelation: "veyr_voss_advice"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veyr_voss_questions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "veyr_voss_questions_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_web_search_settings: {
        Row: {
          api_key: string
          api_keys: Json
          created_at: string
          enabled: boolean
          max_results: number
          provider: string
          research_sources_only: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          api_key?: string
          api_keys?: Json
          created_at?: string
          enabled?: boolean
          max_results?: number
          provider?: string
          research_sources_only?: boolean
          updated_at?: string
          user_id?: string
        }
        Update: {
          api_key?: string
          api_keys?: Json
          created_at?: string
          enabled?: boolean
          max_results?: number
          provider?: string
          research_sources_only?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      veyr_weread_companion_books: {
        Row: {
          author: string | null
          book_id: string
          created_at: string
          finish_reading: boolean | null
          id: string
          kind: string
          last_checked_at: string | null
          last_discussed_at: string | null
          last_progress: number | null
          metadata: NonNullable<Json>
          read_update_time: number | null
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          author?: string | null
          book_id: string
          created_at?: string
          finish_reading?: boolean | null
          id?: string
          kind?: string
          last_checked_at?: string | null
          last_discussed_at?: string | null
          last_progress?: number | null
          metadata?: NonNullable<Json>
          read_update_time?: number | null
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          author?: string | null
          book_id?: string
          created_at?: string
          finish_reading?: boolean | null
          id?: string
          kind?: string
          last_checked_at?: string | null
          last_discussed_at?: string | null
          last_progress?: number | null
          metadata?: NonNullable<Json>
          read_update_time?: number | null
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      veyr_weread_discussions: {
        Row: {
          companion_id: string
          discussed_at: string
          id: string
          item_id: string
          item_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          companion_id: string
          discussed_at?: string
          id?: string
          item_id?: string
          item_type?: string
          user_id: string
        }
        Update: {
          companion_id?: string
          discussed_at?: string
          id?: string
          item_id?: string
          item_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_weread_discussions_companion_id_fkey"
            columns: ["companion_id"]
            isOneToOne: false
            referencedRelation: "veyr_weread_companion_books"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_weread_settings: {
        Row: {
          api_key: string
          enabled: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          api_key: string
          enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          api_key?: string
          enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      veyr_wiki_name_candidates: {
        Row: {
          first_seen_at: string
          id: string
          last_seen_at: string
          linked_wiki_entry_id: string | null
          mention_count: number
          name: string
          normalized_name: string
          resolved_at: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          linked_wiki_entry_id?: string | null
          mention_count?: number
          name: string
          normalized_name: string
          resolved_at?: string | null
          status?: string
          user_id: string
        }
        Update: {
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          linked_wiki_entry_id?: string | null
          mention_count?: number
          name?: string
          normalized_name?: string
          resolved_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_wiki_name_candidates_linked_wiki_entry_id_fkey"
            columns: ["linked_wiki_entry_id"]
            isOneToOne: false
            referencedRelation: "wiki_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      veyr_wiki_relationship_weights: {
        Row: {
          blue_pushes: number
          blue_votes: number
          created_at: string
          green_pushes: number
          green_votes: number
          holds: number
          last_reviewed_at: string | null
          last_vote_at: string | null
          red_pushes: number
          red_votes: number
          score: number
          updated_at: string
          user_id: string
          wiki_entry_id: string
        }
        ComputedFields: never
        Insert: {
          blue_pushes?: number
          blue_votes?: number
          created_at?: string
          green_pushes?: number
          green_votes?: number
          holds?: number
          last_reviewed_at?: string | null
          last_vote_at?: string | null
          red_pushes?: number
          red_votes?: number
          score?: number
          updated_at?: string
          user_id?: string
          wiki_entry_id: string
        }
        Update: {
          blue_pushes?: number
          blue_votes?: number
          created_at?: string
          green_pushes?: number
          green_votes?: number
          holds?: number
          last_reviewed_at?: string | null
          last_vote_at?: string | null
          red_pushes?: number
          red_votes?: number
          score?: number
          updated_at?: string
          user_id?: string
          wiki_entry_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "veyr_wiki_relationship_weights_wiki_entry_id_fkey"
            columns: ["wiki_entry_id"]
            isOneToOne: false
            referencedRelation: "wiki_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      wechat_messages: {
        Row: {
          content: string
          created_at: string | null
          id: string
          role: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string | null
          id?: string
          role: string
          user_id?: string | null
        }
        Update: {
          content?: string
          created_at?: string | null
          id?: string
          role?: string
          user_id?: string | null
        }
        Relationships: []
      }
      weekly_digest: {
        Row: {
          created_at: string | null
          digest_json: Json | null
          digest_text: string | null
          highlights: string[] | null
          id: string
          user_id: string
          week_end: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          digest_json?: Json | null
          digest_text?: string | null
          highlights?: string[] | null
          id?: string
          user_id?: string
          week_end: string
          week_start: string
        }
        Update: {
          created_at?: string | null
          digest_json?: Json | null
          digest_text?: string | null
          highlights?: string[] | null
          id?: string
          user_id?: string
          week_end?: string
          week_start?: string
        }
        Relationships: []
      }
      wiki_entries: {
        Row: {
          aliases: string[]
          category: string
          content: string
          created_at: string | null
          entry_type: string
          id: string
          image_prompt_notes: string
          machine_keys: string[]
          primary_asset_id: string | null
          secondary_asset_id: string | null
          status: string
          tags: string[] | null
          title: string
          updated_at: string | null
          user_id: string | null
          visual_profile: string
        }
        ComputedFields: never
        Insert: {
          aliases?: string[]
          category?: string
          content?: string
          created_at?: string | null
          entry_type?: string
          id?: string
          image_prompt_notes?: string
          machine_keys?: string[]
          primary_asset_id?: string | null
          secondary_asset_id?: string | null
          status?: string
          tags?: string[] | null
          title: string
          updated_at?: string | null
          user_id?: string | null
          visual_profile?: string
        }
        Update: {
          aliases?: string[]
          category?: string
          content?: string
          created_at?: string | null
          entry_type?: string
          id?: string
          image_prompt_notes?: string
          machine_keys?: string[]
          primary_asset_id?: string | null
          secondary_asset_id?: string | null
          status?: string
          tags?: string[] | null
          title?: string
          updated_at?: string | null
          user_id?: string | null
          visual_profile?: string
        }
        Relationships: [
          {
            foreignKeyName: "wiki_entries_primary_asset_id_fkey"
            columns: ["primary_asset_id"]
            isOneToOne: false
            referencedRelation: "veyr_chat_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wiki_entries_secondary_asset_id_fkey"
            columns: ["secondary_asset_id"]
            isOneToOne: false
            referencedRelation: "veyr_chat_assets"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_instruction_configs: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      llm_usage_daily: {
        Row: {
          avg_context_build_ms: number | null
          avg_db_fetch_ms: number | null
          avg_provider_ttft_ms: number | null
          avg_retrieval_ms: number | null
          avg_stream_duration_ms: number | null
          avg_total_latency_ms: number | null
          cache_write_tokens: number | null
          cached_tokens: number | null
          calls: number | null
          completion_tokens: number | null
          cost_usd: number | null
          day: string | null
          history_bytes: number | null
          model: string | null
          module: string | null
          prompt_tokens: number | null
          provider: string | null
          request_payload_bytes: number | null
          retrieval_bytes: number | null
          success: boolean | null
          system_prompt_bytes: number | null
          tool_rounds: number | null
          tool_schema_bytes: number | null
          total_tokens: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      api_conversation_usage: { Args: { p_session: string }; Returns: Json }
      archive_apply_change: { Args: { p_operation: Json }; Returns: Json }
      archive_category_index: {
        Args: { p_after?: string; p_scope: string }
        Returns: {
          created_at: string
          entry_count: number
          id: string
          name: string
          parent_id: string
          scope: string
          sort_order: number
          updated_at: string
          user_id: string
        }[]
      }
      archive_search_entries: {
        Args: {
          p_before_id?: string
          p_before_time?: string
          p_category?: string
          p_scope: string
          p_search?: string
        }
        Returns: {
          aliases: string[]
          category_id: string
          created_at: string
          excerpt: string
          id: string
          importance: string
          keywords: string[]
          source: string
          title: string
          updated_at: string
          user_id: string
        }[]
      }
      claim_pending_wechat_message: {
        Args: { p_worker_id: string }
        Returns: {
          content: string
          created_at: string
          id: string
          idempotency_key: string
          metadata: Json
          retry_count: number
          source: string
          user_id: string
        }[]
      }
      cli_action_append_diary: {
        Args: {
          p_actions: Json
          p_allow_shared?: boolean
          p_diary?: string
          p_task: string
          p_user: string
        }
        Returns: Json
      }
      cli_activity_set_mode: {
        Args: { p_mode: string; p_user: string }
        Returns: Json
      }
      cli_relay_append_diary: {
        Args: {
          p_allow_shared?: boolean
          p_content: string
          p_task: string
          p_title?: string
          p_user: string
        }
        Returns: Json
      }
      cli_relay_plan: {
        Args: { p_paused: boolean; p_roles: Json; p_user: string }
        Returns: undefined
      }
      cli_relay_set_next: {
        Args: { p_at?: string; p_note?: string; p_task: string; p_user: string }
        Returns: Json
      }
      cli_relay_share: {
        Args: {
          p_content: string
          p_task: string
          p_user: string
          p_wake: string
        }
        Returns: Json
      }
      cli_schedule_action_alarm: {
        Args: {
          p_at: string
          p_note?: string
          p_reason?: string
          p_target_role?: string
          p_task: string
          p_user: string
        }
        Returns: Json
      }
      cli_set_self_alarm: {
        Args: { p_at: string; p_note?: string; p_task: string; p_user: string }
        Returns: Json
      }
      cli_wake_dispatch: {
        Args: {
          p_command?: string
          p_paused?: boolean
          p_roles: Json
          p_task?: string
          p_user: string
          p_wake?: string
        }
        Returns: Json
      }
      cli_wake_finish: {
        Args: {
          p_reason?: string
          p_status: string
          p_task: string
          p_user: string
          p_wake: string
        }
        Returns: Json
      }
      cli_wake_plan_day: {
        Args: { p_date: string; p_user: string }
        Returns: undefined
      }
      cli_wake_recover: {
        Args: { p_before: string; p_user: string }
        Returns: number
      }
      cli_wake_slot_available: {
        Args: {
          p_at: string
          p_exclude?: string
          p_kind: string
          p_role: string
          p_user: string
        }
        Returns: boolean
      }
      consume_usage_quota: {
        Args: { p_scope: string; p_user_id: string }
        Returns: number
      }
      conversation_cli_tool_progress: {
        Args: {
          p_progress: Json
          p_started_at: string
          p_task_id: string
          p_user_id: string
        }
        Returns: boolean
      }
      conversation_companion_publish_proactive: {
        Args: {
          p_client_id: string
          p_content: string
          p_generated_at: string
          p_generation_audit: Json
          p_importance?: string
          p_input_summary: string
          p_model: string
          p_raw_output: string
          p_tokens_used: number
          p_topic_fingerprint: string
          p_user_id: string
        }
        Returns: Json
      }
      conversation_direct_commit: {
        Args: {
          p_accepted_at: string
          p_audit?: Json
          p_client_id: string
          p_completed_at: string
          p_content: string
          p_reply: string
          p_sender: string
          p_session_id: string
          p_status?: string
          p_user_id: string
        }
        Returns: Json
      }
      conversation_direct_prepare: {
        Args: {
          p_accepted_at: string
          p_client_id: string
          p_content: string
          p_sender: string
          p_session_id: string
          p_user_id: string
        }
        Returns: Json
      }
      conversation_dispatch_cancel_pending: {
        Args: { p_task_id: string; p_user_id: string }
        Returns: Json
      }
      conversation_dispatch_complete_reply: {
        Args: {
          p_completed_at?: string
          p_content: string
          p_task_id: string
          p_user_id: string
        }
        Returns: Json
      }
      conversation_dispatch_prepare: {
        Args: {
          p_client_created_at?: string
          p_client_id: string
          p_content: string
          p_retry_failed?: boolean
          p_session_id: string
          p_target_sender_keys?: string[]
        }
        Returns: Json
      }
      conversation_dispatch_prepare_durable: {
        Args: {
          p_client_created_at?: string
          p_client_id: string
          p_content: string
          p_retry_failed?: boolean
          p_session_id: string
          p_target_sender_keys?: string[]
          p_user_id: string
        }
        Returns: Json
      }
      conversation_profile_publish: {
        Args: {
          p_context_recipe: Json
          p_conversation_kind: string
          p_default_responder_port_key: string
          p_expected_active_version?: number
          p_handler: string
          p_participant_port_keys: string[]
          p_profile_key: string
          p_rules_prompt_name: string
          p_session_policy: string
          p_singleton_session_key: string
        }
        Returns: {
          active: boolean
          context_recipe: NonNullable<Json>
          conversation_kind: string
          created_at: string
          default_responder_port_key: string
          handler: string
          id: string
          participant_port_keys: string[]
          profile_key: string
          rules_prompt_name: string | null
          session_policy: string
          singleton_session_key: string | null
          updated_at: string
          user_id: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "conversation_profiles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      conversation_session_create: {
        Args: {
          p_display_config?: Json
          p_profile_key: string
          p_session_id: string
          p_title: string
        }
        Returns: {
          archived_at: string | null
          context_revision: number
          conversation_kind: string
          conversation_profile_key: string | null
          created_at: string
          cross_thread_handoff_enabled: boolean
          current_message_id: string | null
          external_conversation_id: string | null
          handler: string
          id: string
          import_source: string | null
          imported_at: string | null
          is_archived: boolean
          optional_skill_prompt_names: string[]
          override_model: string | null
          override_reasoning: boolean | null
          root_message_id: string | null
          routing_config: NonNullable<Json>
          session_key: string | null
          skill_prompt_names: string[]
          source_metadata: NonNullable<Json>
          title: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "sessions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      council_app_mutate: {
        Args: { p_payload: Json; p_request_id: string }
        Returns: Json
      }
      council_submit_report: {
        Args: {
          p_artifacts?: string[]
          p_follow_ups?: string[]
          p_message: string
          p_proposal_id: string
          p_result: string
          p_speaker: string
        }
        Returns: Json
      }
      council_worker_finish: {
        Args: {
          p_artifacts?: string[]
          p_claimed_by: string
          p_command_id: string
          p_executor: string
          p_follow_ups?: string[]
          p_message: string
          p_mode: string
          p_proposal_id: string
          p_result?: string
        }
        Returns: Json
      }
      daitch_mokotoff: { Args: { "": string }; Returns: string[] }
      diary_check_lock: {
        Args: { p_author: string; p_password: string }
        Returns: boolean
      }
      diary_lock_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          author: string
          hint: string
          unlocked: boolean
          unlocked_at: string
          updated_at: string
        }[]
      }
      diary_normalize_passphrase: { Args: { p_text: string }; Returns: string }
      diary_set_lock: {
        Args: {
          p_author: string
          p_hint?: string
          p_password: string
          p_user_id: string
        }
        Returns: {
          author: string
          hint: string
          updated_at: string
        }[]
      }
      dispatch_feed_notifications: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      dmetaphone: { Args: { "": string }; Returns: string }
      dmetaphone_alt: { Args: { "": string }; Returns: string }
      generation_port_publish: {
        Args: {
          p_expected_active_version?: number
          p_identity_prompt_name: string
          p_model_channel_name: string
          p_port_key: string
          p_runtime_kind: string
          p_sop_ref: string
          p_sop_source: string
          p_style_prompt_name: string
          p_target_role: string
        }
        Returns: {
          active: boolean
          created_at: string
          id: string
          identity_prompt_name: string
          model_channel_name: string | null
          port_key: string
          runtime_kind: string
          sop_ref: string | null
          sop_source: string | null
          style_prompt_name: string | null
          target_role: string | null
          updated_at: string
          user_id: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "generation_ports"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_forum_thread_replies_tree: {
        Args: { p_thread_id: string }
        Returns: {
          author_name: string
          author_slot: number
          author_type: string
          body: string
          created_at: string
          depth: number
          id: string
          parent_id: string
          reply_to_author_name: string
          reply_to_reply_id: string
          sort_path: string
          thread_id: string
          user_id: string
        }[]
      }
      get_push_dispatch_secret: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      hamster_owner_user_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      health_steps_gateway: {
        Args: {
          p_action: string
          p_mode?: string
          p_owner: string
          p_revision?: number
          p_snapshot?: Json
        }
        Returns: Json
      }
      lounge_claim_api: {
        Args: { p_owner: string }
        Returns: {
          branch_position: number | null
          client_created_at: string | null
          client_id: string | null
          content: string
          created_at: string
          external_message_id: string | null
          external_parent_message_id: string | null
          id: string
          import_source: string | null
          meta: NonNullable<Json>
          parent_message_id: string | null
          reply_to_id: string | null
          role: string
          sender_key: string | null
          session_id: string
          source_metadata: NonNullable<Json>
          target_sender_keys: string[] | null
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "messages"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      lounge_dispatch_prepare: {
        Args: {
          p_client_id: string
          p_content: string
          p_legacy_browser?: boolean
          p_reply_to?: string
          p_retry_failed?: boolean
          p_sender?: string
          p_session_id: string
          p_targets?: string[]
          p_user_id: string
        }
        Returns: Json
      }
      lounge_manage: {
        Args: { p_action: string; p_id: string; p_name?: string }
        Returns: Json
      }
      lounge_retry_reply: {
        Args: { p_owner: string; p_reply: string }
        Returns: Json
      }
      lounge_set_appearance: {
        Args: { p_color?: string; p_icon: string; p_id: string; p_name: string }
        Returns: Json
      }
      mark_wechat_message_failed: {
        Args: { p_error: string; p_message_id: string; p_worker_id: string }
        Returns: boolean
      }
      mark_wechat_message_sent: {
        Args: { p_message_id: string; p_worker_id: string }
        Returns: boolean
      }
      music_request_tracks: {
        Args: { p_song_ids: number[] }
        Returns: {
          attempts: number
          error: string | null
          lyric: string | null
          play_url: string | null
          quality: string | null
          requested_at: string
          resolved_at: string | null
          song_id: number
          status: string
          translated_lyric: string | null
          updated_at: string
          url_expires_at: string | null
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "music_tracks"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      prompt_template_publish: {
        Args: {
          p_category: string
          p_content: string
          p_expected_active_version?: number
          p_name: string
        }
        Returns: {
          active: boolean
          category: string
          content: string
          created_at: string
          description: string
          id: string
          name: string
          updated_at: string
          user_id: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "prompt_templates"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reset_stuck_wechat_messages: {
        Args: { p_max_retries?: number; p_timeout_minutes?: number }
        Returns: number
      }
      respond_to_approval: {
        Args: { p_decision: string; p_id: string; p_note?: string }
        Returns: {
          created_at: string
          description: string | null
          expires_at: string | null
          id: string
          proposed_action: NonNullable<Json>
          responded_at: string | null
          response_note: string | null
          source_actor: string
          status: string
          title: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "approval_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      restore_snack_post: { Args: { p_post_id: string }; Returns: undefined }
      runtime_control_prepare: {
        Args: {
          p_action: string
          p_client_id: string
          p_confirm_running_tasks?: boolean
          p_target_role: string
        }
        Returns: Json
      }
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      soft_delete_snack_post: {
        Args: { p_post_id: string }
        Returns: undefined
      }
      soft_delete_snack_reply: {
        Args: { p_reply_id: string }
        Returns: undefined
      }
      soundex: { Args: { "": string }; Returns: string }
      stash_folder_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          folder_id: string
          stashed_count: number
          total_count: number
        }[]
      }
      stash_search_items: {
        Args: {
          p_before_id?: string
          p_before_time?: string
          p_folder_id?: string
          p_limit?: number
          p_search?: string
          p_status?: string
        }
        Returns: {
          added_by: string
          content: string | null
          created_at: string
          eaten_at: string | null
          folder_id: string | null
          id: string
          metadata: NonNullable<Json>
          status: string
          tags: string[]
          title: string
          updated_at: string
          url: string | null
          url_key: string | null
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "stash_items"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      text_soundex: { Args: { "": string }; Returns: string }
      unaccent: { Args: { "": string }; Returns: string }
      veyr_append_chat_message: {
        Args: {
          p_client_created_at: string
          p_client_id: string
          p_content: string
          p_meta?: Json
          p_parent_message_id?: string
          p_role: string
          p_session_id: string
          p_use_current_parent?: boolean
        }
        Returns: {
          branch_position: number
          client_created_at: string
          client_id: string
          content: string
          created_at: string
          external_message_id: string
          id: string
          import_source: string
          meta: Json
          parent_message_id: string
          role: string
          session_id: string
          updated_at: string
        }[]
      }
      veyr_append_rp_message: {
        Args: {
          p_content: string
          p_created_at?: string
          p_meta?: Json
          p_parent_message_id?: string
          p_role: string
          p_session_id: string
          p_use_current_parent?: boolean
        }
        Returns: {
          branch_position: number
          client_created_at: string
          client_id: string
          content: string
          created_at: string
          current_message_id: string
          id: string
          meta: Json
          parent_message_id: string
          role: string
          root_message_id: string
          session_id: string
          user_id: string
        }[]
      }
      veyr_chat_archive_context_service: {
        Args: {
          p_after?: number
          p_before?: number
          p_message_id: string
          p_user_id: string
        }
        Returns: {
          branch_position: number
          content: string
          created_at: string
          id: string
          parent_message_id: string
          position: number
          role: string
          session_id: string
        }[]
      }
      veyr_chat_branch_delta: {
        Args: { p_from_tip: string; p_session_id: string; p_to_tip: string }
        Returns: Json
      }
      veyr_chat_branch_path: {
        Args: { p_session_id: string; p_tip_message_id?: string }
        Returns: {
          branch_position: number
          client_created_at: string
          client_id: string
          content: string
          created_at: string
          depth: number
          external_message_id: string
          id: string
          import_source: string
          meta: Json
          parent_message_id: string
          role: string
          session_id: string
        }[]
      }
      veyr_chat_branch_segment: {
        Args: {
          p_limit?: number
          p_session_id: string
          p_tip_message_id: string
        }
        Returns: {
          branch_position: number
          client_created_at: string
          client_id: string
          content: string
          created_at: string
          depth: number
          external_message_id: string
          id: string
          import_source: string
          meta: Json
          parent_message_id: string
          role: string
          session_id: string
        }[]
      }
      veyr_chat_branch_siblings: {
        Args: { p_message_id: string }
        Returns: {
          branch_position: number
          content: string
          created_at: string
          id: string
          is_current: boolean
          parent_message_id: string
          role: string
          session_id: string
        }[]
      }
      veyr_chat_latest_image_asset: {
        Args: { p_session_id: string; p_tip_message_id?: string }
        Returns: string
      }
      veyr_chat_message_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          message_count: number
          session_id: string
        }[]
      }
      veyr_chat_search_text: {
        Args: { p_limit?: number; p_query: string; p_session_id?: string }
        Returns: {
          content: string
          created_at: string
          external_conversation_id: string
          import_source: string
          message_id: string
          parent_message_id: string
          rank: number
          role: string
          session_id: string
          session_title: string
        }[]
      }
      veyr_chat_worker_available: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      veyr_checkpoint_chat_generation: {
        Args: {
          p_claim_token: string
          p_generation_id: string
          p_lease_seconds?: number
          p_partial_content?: string
          p_runner_snapshot: Json
          p_tool_rounds?: number
        }
        Returns: boolean
      }
      veyr_claim_chat_generation: {
        Args: { p_lease_seconds?: number; p_worker_id: string }
        Returns: {
          assistant_client_id: string
          attempt: number
          claim_token: string
          generation_id: string
          runner_snapshot: Json
          session_id: string
          stop_requested: boolean
          user_id: string
          user_message_id: string
          worker_attempt: number
        }[]
      }
      veyr_claim_chat_worker_tool: {
        Args: {
          p_arguments?: Json
          p_claim_token: string
          p_fingerprint: string
          p_generation_id: string
          p_round_index: number
          p_tool_name: string
        }
        Returns: Json
      }
      veyr_commit_library_text_patch: {
        Args: {
          p_etag?: string
          p_expected_updated_at: string
          p_file_id: string
          p_size_bytes: number
          p_source_modified_at?: string
          p_user_id?: string
        }
        Returns: {
          file_id: string
          parse_job_id: string
          parse_status: string
          updated_at: string
        }[]
      }
      veyr_create_provider: {
        Args: {
          p_base_url: string
          p_display_name: string
          p_name: string
          p_secret_name: string
        }
        Returns: string
      }
      veyr_create_provider_v2: {
        Args: {
          p_api_key: string
          p_base_url: string
          p_display_name: string
          p_name: string
        }
        Returns: string
      }
      veyr_delete_chat_branch: {
        Args: { p_message_id: string }
        Returns: {
          current_message_id: string
          deleted_count: number
          root_message_id: string
          session_id: string
        }[]
      }
      veyr_delete_chat_message: {
        Args: { p_message_id: string }
        Returns: {
          current_message_id: string
          root_message_id: string
          session_id: string
        }[]
      }
      veyr_delete_library_file_record: {
        Args: { p_file_id: string }
        Returns: {
          storage_bucket: string
          storage_path: string
          storage_provider: string
        }[]
      }
      veyr_delete_library_file_vectors: {
        Args: { p_file_id: string; p_profile_id: string }
        Returns: number
      }
      veyr_delete_provider: { Args: { p_provider_id: string }; Returns: string }
      veyr_delete_rp_message: {
        Args: { p_message_id: string }
        Returns: {
          current_message_id: string
          root_message_id: string
          session_id: string
        }[]
      }
      veyr_detach_provider_usage: {
        Args: { p_provider_id: string }
        Returns: Json
      }
      veyr_embedding_index_status: {
        Args: { p_profile_id: string }
        Returns: {
          failed_jobs: number
          indexed_items: number
          missing_items: number
          queued_jobs: number
          source_type: string
          stale_items: number
          total_items: number
        }[]
      }
      veyr_enable_model_v2: {
        Args: {
          p_capabilities?: Json
          p_context_length?: number
          p_display_name: string
          p_model_id: string
          p_provider_id: string
        }
        Returns: undefined
      }
      veyr_enqueue_chat_generation: {
        Args: { p_generation_id: string; p_runner_snapshot?: Json }
        Returns: boolean
      }
      veyr_enqueue_embedding_job: {
        Args: {
          p_mode?: string
          p_profile_id: string
          p_source_id?: string
          p_source_type: string
        }
        Returns: string
      }
      veyr_external_mcp_credentials_for_edge: {
        Args: { p_server_ids: string[]; p_user_id: string }
        Returns: {
          header_name: string
          header_value: string
          server_id: string
        }[]
      }
      veyr_external_mcp_delete: { Args: { p_id: string }; Returns: boolean }
      veyr_external_mcp_upsert: {
        Args: {
          p_clear_credential?: boolean
          p_enabled: boolean
          p_endpoint_url: string
          p_header_name?: string
          p_header_value?: string
          p_id: string
          p_name: string
          p_slug: string
        }
        Returns: {
          created_at: string
          enabled: boolean
          endpoint_url: string
          id: string
          name: string
          slug: string
          transport: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "veyr_external_mcp_servers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      veyr_finalize_chat_import: {
        Args: { p_current_external_message_id?: string; p_session_id: string }
        Returns: {
          current_message_id: string
          message_count: number
          root_message_id: string
          session_id: string
        }[]
      }
      veyr_finish_chat_generation_worker: {
        Args: {
          p_claim_token: string
          p_error?: string
          p_generation_id: string
          p_outcome: string
          p_retry_after_seconds?: number
        }
        Returns: boolean
      }
      veyr_finish_chat_worker_tool: {
        Args: {
          p_claim_token: string
          p_fingerprint: string
          p_generation_id: string
          p_result: Json
          p_status: string
        }
        Returns: boolean
      }
      veyr_heartbeat_chat_generation: {
        Args: {
          p_claim_token: string
          p_generation_id: string
          p_lease_seconds?: number
        }
        Returns: boolean
      }
      veyr_import_chat_message_batch: {
        Args: { p_messages: Json; p_session_id: string }
        Returns: number
      }
      veyr_import_chat_session: {
        Args: {
          p_created_at?: string
          p_current_external_message_id?: string
          p_external_conversation_id: string
          p_source_metadata?: Json
          p_title: string
          p_updated_at?: string
        }
        Returns: string
      }
      veyr_library_chunk_neighbors: {
        Args: {
          p_after?: number
          p_before?: number
          p_chunk_id: string
          p_user_id?: string
        }
        Returns: {
          chapter: string
          chunk_id: string
          chunk_index: number
          content: string
          file_id: string
          file_name: string
          heading: string
          is_anchor: boolean
          page_end: number
          page_start: number
          source_locator: Json
        }[]
      }
      veyr_library_file_index_status: {
        Args: { p_profile_id: string }
        Returns: {
          file_id: string
          indexed_items: number
          missing_items: number
          stale_items: number
          total_items: number
        }[]
      }
      veyr_library_search_hybrid: {
        Args: {
          p_file_id?: string
          p_limit?: number
          p_profile_id?: string
          p_query: string
          p_query_embedding?: string
          p_user_id?: string
        }
        Returns: {
          chapter: string
          chunk_id: string
          chunk_index: number
          content: string
          file_id: string
          file_name: string
          heading: string
          hybrid_score: number
          lexical_rank: number
          lexical_score: number
          page_end: number
          page_start: number
          retrieval_mode: string
          source_locator: Json
          vector_rank: number
          vector_score: number
        }[]
      }
      veyr_library_search_hybrid_scoped: {
        Args: {
          p_file_id?: string
          p_limit?: number
          p_match_all_tags?: boolean
          p_profile_id?: string
          p_query: string
          p_query_embedding?: string
          p_source_type?: string
          p_tags?: string[]
          p_user_id?: string
        }
        Returns: {
          chapter: string
          chunk_id: string
          chunk_index: number
          content: string
          file_id: string
          file_name: string
          file_source_type: string
          file_tags: string[]
          heading: string
          hybrid_score: number
          lexical_rank: number
          lexical_score: number
          page_end: number
          page_start: number
          retrieval_mode: string
          source_locator: Json
          vector_rank: number
          vector_score: number
        }[]
      }
      veyr_library_search_text: {
        Args: { p_file_id?: string; p_limit?: number; p_query: string }
        Returns: {
          chapter: string
          chunk_id: string
          chunk_index: number
          content: string
          file_id: string
          heading: string
          page_end: number
          page_start: number
          rank: number
          source_locator: Json
        }[]
      }
      veyr_memory_best_effort_text: {
        Args: {
          p_group_id?: string
          p_limit?: number
          p_query: string
          p_status?: string
          p_user_id?: string
        }
        Returns: {
          content: string
          created_at: string
          lexical_score: number
          memory_id: string
          source: string
          status: string
          updated_at: string
        }[]
      }
      veyr_memory_list_unassigned: {
        Args: { p_limit?: number; p_user_id?: string }
        Returns: {
          content: string
          memory_id: string
          status: string
          updated_at: string
        }[]
      }
      veyr_memory_recent_group_context: {
        Args: {
          p_group_limit?: number
          p_memory_limit_per_group?: number
          p_status?: string
          p_user_id?: string
        }
        Returns: {
          content: string
          group_id: string
          group_summary: string
          group_title: string
          group_updated_at: string
          is_pinned: boolean
          memory_id: string
          memory_updated_at: string
          pin_order: number
        }[]
      }
      veyr_memory_search_group_hybrid: {
        Args: {
          p_group_id: string
          p_limit?: number
          p_profile_id?: string
          p_query: string
          p_query_embedding?: string
          p_status?: string
          p_user_id?: string
        }
        Returns: {
          content: string
          created_at: string
          hybrid_score: number
          lexical_rank: number
          lexical_score: number
          memory_id: string
          retrieval_mode: string
          source: string
          status: string
          updated_at: string
          vector_rank: number
          vector_score: number
        }[]
      }
      veyr_memory_search_hybrid: {
        Args: {
          p_limit?: number
          p_profile_id?: string
          p_query: string
          p_query_embedding?: string
          p_status?: string
          p_user_id?: string
        }
        Returns: {
          content: string
          created_at: string
          hybrid_score: number
          lexical_rank: number
          lexical_score: number
          memory_id: string
          retrieval_mode: string
          source: string
          status: string
          updated_at: string
          vector_rank: number
          vector_score: number
        }[]
      }
      veyr_memory_search_text: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          content: string
          created_at: string
          memory_id: string
          rank: number
          source: string
          status: string
        }[]
      }
      veyr_merge_weread_companion_books: {
        Args: { p_source_book_id: string; p_target_book_id: string }
        Returns: Json
      }
      veyr_preview_chat_branch_delete: {
        Args: { p_message_id: string }
        Returns: {
          current_inside_branch: boolean
          delete_count: number
          session_id: string
          sibling_count: number
        }[]
      }
      veyr_provider_dependency_report: {
        Args: { p_provider_id: string }
        Returns: Json
      }
      veyr_purge_provider_trash: {
        Args: { p_trash_id: string }
        Returns: undefined
      }
      veyr_record_wiki_relationship_signal: {
        Args: {
          p_direction: string
          p_user_id: string
          p_wiki_entry_id: string
        }
        Returns: {
          direction: string
          duplicate_today: boolean
          previous_color: string
          relationship_color: string
          title: string
          updated_at: string
        }[]
      }
      veyr_record_wiki_relationship_vote: {
        Args: { p_user_id: string; p_vote: string; p_wiki_entry_id: string }
        Returns: {
          duplicate_today: boolean
          relationship_color: string
          title: string
          updated_at: string
          vote: string
        }[]
      }
      veyr_register_library_file: {
        Args: {
          p_etag?: string
          p_file_name: string
          p_metadata?: Json
          p_mime_type?: string
          p_sha256?: string
          p_size_bytes?: number
          p_source_modified_at?: string
          p_storage_bucket: string
          p_storage_path: string
          p_storage_provider: string
        }
        Returns: {
          changed: boolean
          file_id: string
          parse_job_id: string
          parse_status: string
        }[]
      }
      veyr_request_stop_chat_generation: {
        Args: { p_generation_id: string }
        Returns: boolean
      }
      veyr_reset_library_parse_for_version: {
        Args: {
          p_expected_updated_at: string
          p_job_id: string
          p_parser_version: string
        }
        Returns: {
          updated_at: string
        }[]
      }
      veyr_restore_provider: { Args: { p_trash_id: string }; Returns: string }
      veyr_rp_branch_path: {
        Args: { p_session_id: string; p_tip_message_id?: string }
        Returns: {
          branch_position: number
          client_created_at: string
          client_id: string
          content: string
          created_at: string
          depth: number
          id: string
          meta: Json
          parent_message_id: string
          role: string
          session_id: string
          user_id: string
        }[]
      }
      veyr_set_active_embedding_profile: {
        Args: { p_profile_id: string }
        Returns: undefined
      }
      veyr_set_active_provider: {
        Args: { p_provider_id: string }
        Returns: undefined
      }
      veyr_set_current_chat_branch: {
        Args: { p_session_id: string; p_tip_message_id: string }
        Returns: boolean
      }
      veyr_set_current_rp_branch: {
        Args: { p_session_id: string; p_tip_message_id: string }
        Returns: boolean
      }
      veyr_set_default_model: {
        Args: { p_model_id: string; p_provider_id: string }
        Returns: undefined
      }
      veyr_set_embedding_job_status: {
        Args: { p_action: string; p_job_id: string }
        Returns: string
      }
      veyr_set_message_context_excluded: {
        Args: { p_excluded: boolean; p_message_id: string }
        Returns: {
          id: string
          meta: Json
        }[]
      }
      veyr_set_message_summary_protected: {
        Args: { p_message_id: string; p_protected: boolean }
        Returns: {
          id: string
          meta: Json
        }[]
      }
      veyr_set_session_skill_policy: {
        Args: {
          p_optional_names: string[]
          p_required_names: string[]
          p_session_id: string
        }
        Returns: Json
      }
      veyr_set_session_skills: {
        Args: { p_session_id: string; p_skill_names: string[] }
        Returns: string[]
      }
      veyr_skill_publish: {
        Args: {
          p_content: string
          p_description: string
          p_expected_active_version?: number
          p_name: string
        }
        Returns: {
          active: boolean
          category: string
          content: string
          created_at: string
          description: string
          id: string
          name: string
          updated_at: string
          user_id: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "prompt_templates"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      veyr_skill_retire: {
        Args: { p_expected_active_version?: number; p_name: string }
        Returns: Json
      }
      veyr_switch_chat_sibling: {
        Args: { p_direction: number; p_message_id: string }
        Returns: {
          selected_message_id: string
          session_id: string
          sibling_count: number
          sibling_index: number
          tip_message_id: string
        }[]
      }
      veyr_switch_rp_sibling: {
        Args: { p_direction: number; p_message_id: string }
        Returns: {
          selected_message_id: string
          session_id: string
          sibling_count: number
          sibling_index: number
          tip_message_id: string
        }[]
      }
      veyr_trash_provider: { Args: { p_provider_id: string }; Returns: string }
      veyr_voss_answer_question: {
        Args: {
          p_answer: string
          p_question_id: string
          p_source_model?: string
          p_title?: string
        }
        Returns: string
      }
      veyr_voss_search_advice: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          content: string
          id: string
          rank: number
          source_label: string
          source_model: string
          title: string
          updated_at: string
        }[]
      }
      veyr_wiki_candidate_note: {
        Args: { p_name: string }
        Returns: {
          first_seen_at: string
          id: string
          last_seen_at: string
          linked_wiki_entry_id: string | null
          mention_count: number
          name: string
          normalized_name: string
          resolved_at: string | null
          status: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "veyr_wiki_name_candidates"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      veyr_wiki_candidate_resolve: {
        Args: {
          p_id: string
          p_linked_wiki_entry_id?: string
          p_status: string
        }
        Returns: {
          first_seen_at: string
          id: string
          last_seen_at: string
          linked_wiki_entry_id: string | null
          mention_count: number
          name: string
          normalized_name: string
          resolved_at: string | null
          status: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "veyr_wiki_name_candidates"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      veyr_worker_announce: {
        Args: {
          p_capabilities?: Json
          p_status?: string
          p_version?: string
          p_worker_id: string
          p_worker_kind: string
        }
        Returns: boolean
      }
      veyr_worker_finalize_chat_reply: {
        Args: {
          p_claim_token: string
          p_content: string
          p_generation_id: string
          p_meta?: Json
        }
        Returns: {
          advanced_current_tip: boolean
          message_id: string
          session_id: string
        }[]
      }
      wiki_save_entry: {
        Args: { p_base?: Json; p_fields: Json; p_id: string }
        Returns: string
      }
      wiki_search_entries: {
        Args: {
          p_before_id?: string
          p_before_time?: string
          p_category?: string
          p_limit?: number
          p_link_title?: string
          p_search?: string
          p_status?: string
          p_tag?: string
        }
        Returns: {
          category: string
          created_at: string
          id: string
          status: string
          tags: string[]
          title: string
          updated_at: string
          user_id: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
