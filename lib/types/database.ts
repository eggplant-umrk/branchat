// DB の型（supabase gen types typescript と同じ形で手書き）
// Docker が使えるようになったら `npm run db:types` で生成し直して置き換える。
// このファイルはリーダーだけが書く。

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          display_name: string
          created_at: string
        }
        Insert: {
          id: string
          display_name?: string
          created_at?: string
        }
        Update: {
          id?: string
          display_name?: string
          created_at?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          id: string
          name: string
          created_by: string | null
          created_at: string
          stale_after_days: number
          /** デモのプロジェクトの印（migration 0019）。画面からは入れられない・変えられない */
          is_demo: boolean
          /** デモの見本の場面（migration 0023）。sales・pta・dev。ふつうのプロジェクトは null。画面からは入れられない・変えられない */
          demo_scene: string | null
        }
        Insert: {
          id?: string
          name: string
          created_by?: string | null
          created_at?: string
          stale_after_days?: number
        }
        Update: {
          id?: string
          name?: string
          created_by?: string | null
          created_at?: string
          stale_after_days?: number
        }
        Relationships: [
          {
            foreignKeyName: "projects_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      project_members: {
        Row: {
          project_id: string
          user_id: string
          role: Database["public"]["Enums"]["member_role"]
          created_at: string
        }
        Insert: {
          project_id: string
          user_id: string
          role?: Database["public"]["Enums"]["member_role"]
          created_at?: string
        }
        Update: {
          project_id?: string
          user_id?: string
          role?: Database["public"]["Enums"]["member_role"]
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_members_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      main_items: {
        Row: {
          id: string
          project_id: string
          kind: Database["public"]["Enums"]["main_item_kind"]
          title: string
          body: string
          assignee_id: string | null
          due_date: string | null
          ball_holder_id: string | null
          next_review_date: string | null
          status: Database["public"]["Enums"]["main_item_status"]
          source_branch_id: string | null
          source_message_id: string | null
          created_at: string
          updated_at: string
          conclusion: string | null
          replaces_item_id: string | null
        }
        Insert: {
          id?: string
          project_id: string
          kind: Database["public"]["Enums"]["main_item_kind"]
          title: string
          body?: string
          assignee_id?: string | null
          due_date?: string | null
          ball_holder_id?: string | null
          next_review_date?: string | null
          status?: Database["public"]["Enums"]["main_item_status"]
          source_branch_id?: string | null
          source_message_id?: string | null
          created_at?: string
          updated_at?: string
          conclusion?: string | null
          replaces_item_id?: string | null
        }
        Update: {
          id?: string
          project_id?: string
          kind?: Database["public"]["Enums"]["main_item_kind"]
          title?: string
          body?: string
          assignee_id?: string | null
          due_date?: string | null
          ball_holder_id?: string | null
          next_review_date?: string | null
          status?: Database["public"]["Enums"]["main_item_status"]
          source_branch_id?: string | null
          source_message_id?: string | null
          created_at?: string
          updated_at?: string
          conclusion?: string | null
          replaces_item_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "main_items_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "main_items_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "main_items_ball_holder_id_fkey"
            columns: ["ball_holder_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "main_items_source_message_fkey"
            columns: ["source_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      branches: {
        Row: {
          id: string
          project_id: string
          title: string
          parent_main_item_id: string | null
          origin: Database["public"]["Enums"]["branch_origin"]
          state: Database["public"]["Enums"]["branch_state"]
          last_message_at: string | null
          created_by: string | null
          created_at: string
          agent_token_id: string | null
        }
        Insert: {
          id?: string
          project_id: string
          title: string
          parent_main_item_id?: string | null
          origin?: Database["public"]["Enums"]["branch_origin"]
          state?: Database["public"]["Enums"]["branch_state"]
          last_message_at?: string | null
          created_by?: string | null
          created_at?: string
          agent_token_id?: string | null
        }
        Update: {
          id?: string
          project_id?: string
          title?: string
          parent_main_item_id?: string | null
          origin?: Database["public"]["Enums"]["branch_origin"]
          state?: Database["public"]["Enums"]["branch_state"]
          last_message_at?: string | null
          created_by?: string | null
          created_at?: string
          agent_token_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "branches_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "branches_parent_main_item_id_project_id_fkey"
            columns: ["parent_main_item_id", "project_id"]
            isOneToOne: false
            referencedRelation: "main_items"
            referencedColumns: ["id", "project_id"]
          },
          {
            foreignKeyName: "branches_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          id: string
          branch_id: string
          user_id: string | null
          body: string
          created_at: string
          agent_token_id: string | null
        }
        Insert: {
          id?: string
          branch_id: string
          user_id?: string | null
          body: string
          created_at?: string
          agent_token_id?: string | null
        }
        Update: {
          id?: string
          branch_id?: string
          user_id?: string | null
          body?: string
          created_at?: string
          agent_token_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      merge_requests: {
        Row: {
          id: string
          branch_id: string
          status: Database["public"]["Enums"]["merge_request_status"]
          created_by: string | null
          merged_by: string | null
          merged_at: string | null
          created_at: string
          opened_at: string | null
          rejected_by: string | null
          rejected_at: string | null
          agent_token_id: string | null
        }
        Insert: {
          id?: string
          branch_id: string
          status?: Database["public"]["Enums"]["merge_request_status"]
          created_by?: string | null
          merged_by?: string | null
          merged_at?: string | null
          created_at?: string
          opened_at?: string | null
          rejected_by?: string | null
          rejected_at?: string | null
          agent_token_id?: string | null
        }
        Update: {
          id?: string
          branch_id?: string
          status?: Database["public"]["Enums"]["merge_request_status"]
          created_by?: string | null
          merged_by?: string | null
          merged_at?: string | null
          created_at?: string
          opened_at?: string | null
          rejected_by?: string | null
          rejected_at?: string | null
          agent_token_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "merge_requests_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
        ]
      }
      merge_request_items: {
        Row: {
          id: string
          merge_request_id: string
          op: Database["public"]["Enums"]["merge_op"]
          target_main_item_id: string | null
          kind: Database["public"]["Enums"]["main_item_kind"] | null
          title: string | null
          body: string | null
          assignee_id: string | null
          due_date: string | null
          ball_holder_id: string | null
          next_review_date: string | null
          source_message_ids: string[]
          conclusion: string | null
          agent_token_id: string | null
          /** AI が入れて、まだ人が手を入れていない項目（0027。人は書けない） */
          from_ai: boolean
        }
        Insert: {
          id?: string
          merge_request_id: string
          op: Database["public"]["Enums"]["merge_op"]
          target_main_item_id?: string | null
          kind?: Database["public"]["Enums"]["main_item_kind"] | null
          title?: string | null
          body?: string | null
          assignee_id?: string | null
          due_date?: string | null
          ball_holder_id?: string | null
          next_review_date?: string | null
          source_message_ids?: string[]
          conclusion?: string | null
          agent_token_id?: string | null
          from_ai?: boolean
        }
        Update: {
          id?: string
          merge_request_id?: string
          op?: Database["public"]["Enums"]["merge_op"]
          target_main_item_id?: string | null
          kind?: Database["public"]["Enums"]["main_item_kind"] | null
          title?: string | null
          body?: string | null
          assignee_id?: string | null
          due_date?: string | null
          ball_holder_id?: string | null
          next_review_date?: string | null
          source_message_ids?: string[]
          conclusion?: string | null
          agent_token_id?: string | null
          from_ai?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "merge_request_items_merge_request_id_fkey"
            columns: ["merge_request_id"]
            isOneToOne: false
            referencedRelation: "merge_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      main_history: {
        Row: {
          id: string
          project_id: string
          main_item_id: string | null
          merge_request_id: string | null
          op: Database["public"]["Enums"]["merge_op"]
          before: Json | null
          after: Json | null
          created_at: string
          manual: boolean
          changed_by: string | null
          source_message_id: string | null
          reverts_history_id: string | null
        }
        Insert: {
          id?: string
          project_id: string
          main_item_id?: string | null
          merge_request_id?: string | null
          op: Database["public"]["Enums"]["merge_op"]
          before?: Json | null
          after?: Json | null
          created_at?: string
          manual?: boolean
          changed_by?: string | null
          source_message_id?: string | null
          reverts_history_id?: string | null
        }
        Update: {
          id?: string
          project_id?: string
          main_item_id?: string | null
          merge_request_id?: string | null
          op?: Database["public"]["Enums"]["merge_op"]
          before?: Json | null
          after?: Json | null
          created_at?: string
          manual?: boolean
          changed_by?: string | null
          source_message_id?: string | null
          reverts_history_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "main_history_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_visits: {
        Row: {
          project_id: string
          user_id: string
          last_seen_at: string
        }
        Insert: {
          project_id: string
          user_id: string
          last_seen_at?: string
        }
        Update: {
          project_id?: string
          user_id?: string
          last_seen_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_visits_project_id_user_id_fkey"
            columns: ["project_id", "user_id"]
            isOneToOne: true
            referencedRelation: "project_members"
            referencedColumns: ["project_id", "user_id"]
          },
        ]
      }
      /** 話し合いを最後に読んだ時刻（migration 0034）。自分の行だけ読める。書くのは mark_branch_read だけ */
      branch_reads: {
        Row: {
          branch_id: string
          user_id: string
          last_read_at: string
        }
        Insert: {
          branch_id: string
          user_id: string
          last_read_at?: string
        }
        Update: {
          branch_id?: string
          user_id?: string
          last_read_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "branch_reads_branch_id_fkey"
            columns: ["branch_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "branch_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      /** 新規登録を許した人のメール（migration 0020）。画面からは読めない。SQL エディタで入れる */
      signup_allowlist: {
        Row: {
          email: string
          note: string
          created_at: string
        }
        Insert: {
          email: string
          note?: string
          created_at?: string
        }
        Update: {
          email?: string
          note?: string
          created_at?: string
        }
        Relationships: []
      }
      /** デモの 2 人目を入れる合言葉（migration 0030）。画面からは読めない・書けない */
      demo_partner_invites: {
        Row: {
          project_id: string
          owner_id: string
          code_hash: string
          expires_at: string
          created_at: string
        }
        Insert: {
          project_id: string
          owner_id: string
          code_hash: string
          expires_at: string
          created_at?: string
        }
        Update: {
          project_id?: string
          owner_id?: string
          code_hash?: string
          expires_at?: string
          created_at?: string
        }
        Relationships: []
      }
      /** デモの 2 人目と、組んだ owner（migration 0030）。画面からは読めない・書けない */
      demo_partners: {
        Row: {
          user_id: string
          owner_id: string
          created_at: string
        }
        Insert: {
          user_id: string
          owner_id: string
          created_at?: string
        }
        Update: {
          user_id?: string
          owner_id?: string
          created_at?: string
        }
        Relationships: []
      }
      ai_usage: {
        Row: {
          id: string
          user_id: string
          project_id: string | null
          kind: string
          provider: string | null
          created_at: string
          model: string | null
          input_tokens: number | null
          output_tokens: number | null
          cost_usd: number | null
        }
        Insert: {
          id?: string
          user_id?: string
          project_id?: string | null
          kind: string
          provider?: string | null
          created_at?: string
          model?: string | null
          input_tokens?: number | null
          output_tokens?: number | null
          cost_usd?: number | null
        }
        Update: {
          id?: string
          user_id?: string
          project_id?: string | null
          kind?: string
          provider?: string | null
          created_at?: string
          model?: string | null
          input_tokens?: number | null
          output_tokens?: number | null
          cost_usd?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_events: {
        Row: {
          id: string
          project_id: string
          kind: string
          user_id: string | null
          detail: Json
          created_at: string
        }
        Insert: {
          id?: string
          project_id: string
          kind: string
          user_id?: string | null
          detail?: Json
          created_at?: string
        }
        Update: {
          id?: string
          project_id?: string
          kind?: string
          user_id?: string | null
          detail?: Json
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_events_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_tokens: {
        Row: {
          id: string
          project_id: string
          name: string
          // 列の権限で、画面（authenticated）からは読めない。select では列を選ぶこと（AGENT_TOKEN_COLUMNS）
          token_hash: string
          token_hint: string
          created_by: string | null
          created_at: string
          last_used_at: string | null
          revoked_at: string | null
          revoked_by: string | null
        }
        Insert: {
          id?: string
          project_id: string
          name: string
          token_hash: string
          token_hint: string
          created_by?: string | null
          created_at?: string
          last_used_at?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Update: {
          id?: string
          project_id?: string
          name?: string
          token_hash?: string
          token_hint?: string
          created_by?: string | null
          created_at?: string
          last_used_at?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_tokens_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_token_usage: {
        Row: {
          id: string
          token_id: string
          kind: string
          created_at: string
        }
        Insert: {
          id?: string
          token_id: string
          kind: string
          created_at?: string
        }
        Update: {
          id?: string
          token_id?: string
          kind?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_token_usage_token_id_fkey"
            columns: ["token_id"]
            isOneToOne: false
            referencedRelation: "agent_tokens"
            referencedColumns: ["id"]
          },
        ]
      }
      /** 反映のお願いの項目ごとのコメント（第7周 PB、migration 0029）。直す・消すは無い */
      merge_request_item_comments: {
        Row: {
          id: string
          merge_request_item_id: string
          user_id: string | null
          body: string
          created_at: string
        }
        Insert: {
          id?: string
          merge_request_item_id: string
          user_id?: string | null
          body: string
          created_at?: string
        }
        Update: {
          id?: string
          merge_request_item_id?: string
          user_id?: string | null
          body?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "merge_request_item_comments_merge_request_item_id_fkey"
            columns: ["merge_request_item_id"]
            isOneToOne: false
            referencedRelation: "merge_request_items"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_member_by_email: {
        Args: { p_project_id: string; p_email: string }
        Returns: Json
      }
      can_access_branch: {
        Args: { p_branch_id: string }
        Returns: boolean
      }
      can_access_merge_request: {
        Args: { p_merge_request_id: string }
        Returns: boolean
      }
      is_project_member: {
        Args: { p_project_id: string }
        Returns: boolean
      }
      is_project_owner: {
        Args: { p_project_id: string }
        Returns: boolean
      }
      shares_project_with: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      open_merge_request: {
        Args: { p_merge_request_id: string }
        Returns: Json
      }
      reject_merge_request: {
        Args: { p_merge_request_id: string }
        Returns: Json
      }
      merge_merge_request: {
        Args: { p_merge_request_id: string }
        Returns: Json
      }
      can_access_merge_request_item: {
        Args: { p_item_id: string }
        Returns: boolean
      }
      merge_request_item_is_active: {
        Args: { p_item_id: string }
        Returns: boolean
      }
      /** 進めている反映のお願いどうしが同じ項目を変える・終える行（第7周 PB、migration 0029） */
      merge_request_conflicts: {
        Args: { p_project_id: string }
        Returns: {
          main_item_id: string
          merge_request_id: string
          merge_request_item_id: string
          op: Database["public"]["Enums"]["merge_op"]
          status: Database["public"]["Enums"]["merge_request_status"]
          branch_id: string
        }[]
      }
      /** 反映のお願いを作ったあとに、対象の項目が変わった記録（第7周 PB、migration 0029） */
      merge_request_changed_since: {
        Args: { p_merge_request_id: string }
        Returns: {
          main_item_id: string
          history_id: string
          by_merge_request_id: string | null
          op: Database["public"]["Enums"]["merge_op"]
          changed_at: string
        }[]
      }
      touch_project_visit: {
        Args: { p_project_id: string }
        Returns: string | null
      }
      /** 話し合いを読んだ時刻を今にする（migration 0034。話し合いに入れる人だけ） */
      mark_branch_read: {
        Args: { p_branch_id: string }
        Returns: undefined
      }
      /** プロジェクトの話し合いごとの、自分でない人の新しい発言の数（migration 0034。0 件の話し合いは返らない。100 で頭打ち） */
      branch_unread_counts: {
        Args: { p_project_id: string }
        Returns: { branch_id: string; unread: number }[]
      }
      /**
       * デモのプロジェクトを作る（匿名ログインの人だけ。1 人 1 つまで）。戻り値はプロジェクトの id
       * p_scene（migration 0023）：無し＝持っていればそれを開く。違う場面＝古いデモを消して作り直す。知らない値は sales
       */
      create_demo_project: {
        Args: { p_scene?: string }
        Returns: string
      }
      /** デモに入り直す：今の場面の見本を作り直す（migration 0024）。戻り値は新しいプロジェクトの id */
      reset_demo_project: {
        Args: never
        Returns: string
      }
      /** デモの見本を入れる（migration 0023。create_demo_project の中からだけ）。画面からは呼べない */
      demo_seed_sales: {
        Args: { p_project_id: string; p_uid: string; p_now: string }
        Returns: undefined
      }
      demo_align_history: {
        Args: { p_project_id: string }
        Returns: undefined
      }
      /** デモの視点の切り替え（migration 0030）：owner が 2 人目を入れる合言葉を出す。戻り値は合言葉（10 分・一度きり） */
      issue_demo_partner_code: {
        Args: { p_project_id: string }
        Returns: string
      }
      /** デモの視点の切り替え（migration 0030）：2 人目が合言葉でデモのプロジェクトの member になる。戻り値はプロジェクトの id */
      join_demo_project: {
        Args: { p_code: string }
        Returns: string
      }
      /** dev の見本の反映のお願いを AI セッションが出した形にする（migration 0030。create_demo_project の中からだけ） */
      demo_mark_agent_request: {
        Args: { p_project_id: string; p_uid: string }
        Returns: undefined
      }
      demo_seed_pta: {
        Args: { p_project_id: string; p_uid: string; p_now: string }
        Returns: undefined
      }
      demo_seed_dev: {
        Args: { p_project_id: string; p_uid: string; p_now: string }
        Returns: undefined
      }
      /** Supabase Auth が新規登録の前に呼ぶ（migration 0020）。画面からは呼べない */
      hook_before_user_created: {
        Args: { event: Json }
        Returns: Json
      }
      /** 呼んだ人が匿名ログイン（デモ）の人か */
      is_anonymous_user: {
        Args: never
        Returns: boolean
      }
      import_meeting: {
        Args: {
          p_project_id: string
          p_title: string
          p_parent_main_item_id: string | null
          p_chunks: string[]
        }
        Returns: string
      }
      reserve_ai_usage: {
        Args: { p_project_id: string; p_kind: string; p_limit: number; p_provider?: string | null }
        Returns: Json
      }
      record_ai_cost: {
        Args: { p_usage_id: string; p_model: string; p_input_tokens: number; p_output_tokens: number; p_cost_usd: number }
        Returns: Json
      }
      ai_cost_today: {
        Args: never
        Returns: number
      }
      claude_cost_since: {
        Args: { p_since: string }
        Returns: number
      }
      add_candidates_to_draft: {
        Args: { p_branch_id: string; p_items: Json }
        Returns: Json
      }
      redo_ai_draft: {
        Args: { p_branch_id: string; p_items: Json }
        Returns: Json
      }
      issue_agent_token: {
        Args: { p_project_id: string; p_name: string }
        Returns: Json
      }
      revoke_agent_token: {
        Args: { p_token_id: string }
        Returns: Json
      }
      agent_get_context: {
        Args: { p_token_hash: string; p_limit: number }
        Returns: Json
      }
      agent_create_branch: {
        Args: {
          p_token_hash: string
          p_limit: number
          p_title: string
          p_parent_main_item_id?: string
          p_body?: string
        }
        Returns: Json
      }
      agent_post_message: {
        Args: { p_token_hash: string; p_limit: number; p_branch_id: string; p_body: string }
        Returns: Json
      }
      agent_add_draft_items: {
        Args: { p_token_hash: string; p_limit: number; p_branch_id: string; p_items: Json }
        Returns: Json
      }
      quick_update_main_item: {
        Args: {
          p_item_id: string
          p_status?: Database["public"]["Enums"]["main_item_status"]
          p_ball_holder_id?: string
          p_clear_ball_holder?: boolean
          p_next_review_date?: string
          p_clear_next_review_date?: boolean
          p_conclusion?: string
        }
        Returns: Json
      }
      decide_from_message: {
        Args: {
          p_message_id: string
          p_title: string
          p_kind?: Database["public"]["Enums"]["main_item_kind"]
          p_body?: string
          p_replace_item_id?: string
        }
        Returns: Json
      }
      revert_main_history: {
        Args: { p_history_id: string }
        Returns: Json
      }
    }
    Enums: {
      member_role: "owner" | "member"
      main_item_kind: "decision" | "task" | "pending"
      main_item_status: "open" | "done" | "superseded"
      branch_origin: "chat" | "meeting"
      branch_state: "discussing" | "merge_pending" | "merged" | "stale" | "closed"
      merge_request_status: "draft" | "open" | "merged" | "rejected"
      merge_op: "add" | "update" | "close"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

// ---------------------------------------------------------------
// 画面のコードで使う短い名前
// ---------------------------------------------------------------
type PublicSchema = Database["public"]

export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"]
export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"]
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"]
export type Enums<T extends keyof PublicSchema["Enums"]> = PublicSchema["Enums"][T]

export type Profile = Tables<"profiles">
export type Project = Tables<"projects">
export type ProjectMember = Tables<"project_members">
export type MainItem = Tables<"main_items">
export type Branch = Tables<"branches">
export type Message = Tables<"messages">
export type MergeRequest = Tables<"merge_requests">
export type MergeRequestItem = Tables<"merge_request_items">
export type MainHistory = Tables<"main_history">

export type MemberRole = Enums<"member_role">
export type MainItemKind = Enums<"main_item_kind">
export type MainItemStatus = Enums<"main_item_status">
export type BranchOrigin = Enums<"branch_origin">
export type BranchState = Enums<"branch_state">

// add_member_by_email の戻り値
export type AddMemberResult = {
  status: "added" | "already_member"
  user_id: string
  display_name: string | null
}

// 画面に出す日本語のラベル（担当が共通で使う）
export const MAIN_ITEM_KIND_LABEL: Record<MainItemKind, string> = {
  decision: "決定",
  task: "やること",
  pending: "保留",
}

export const MAIN_ITEM_STATUS_LABEL: Record<MainItemStatus, string> = {
  open: "未完了",
  done: "完了",
  superseded: "置き換え済み",
}

export const BRANCH_STATE_LABEL: Record<BranchState, string> = {
  discussing: "話し合い中",
  merge_pending: "反映のお願い中",
  merged: "反映ずみ",
  stale: "止まっている",
  closed: "終わった",
}

export const BRANCH_ORIGIN_LABEL: Record<BranchOrigin, string> = {
  chat: "チャット",
  meeting: "議事録",
}

// ---------------------------------------------------------------
// マージ依頼（担当A が足した）
// ---------------------------------------------------------------
export type MergeRequestStatus = Enums<"merge_request_status">
export type MergeOp = Enums<"merge_op">

// open_merge_request / reject_merge_request の戻り値
export type MergeRequestTransitionResult = {
  id: string
  status: "open" | "rejected"
}

// merge_merge_request の戻り値
export type MergeResult = {
  id: string
  status: "merged"
  added: number
  updated: number
  closed: number
}

export const MERGE_REQUEST_STATUS_LABEL: Record<MergeRequestStatus, string> = {
  draft: "下書き",
  open: "確かめ待ち",
  merged: "反映ずみ",
  rejected: "見送り",
}

export const MERGE_OP_LABEL: Record<MergeOp, string> = {
  add: "足す",
  update: "変える",
  close: "終える",
}

// ---------------------------------------------------------------
// 前回プロジェクトを見た時刻（担当E が足した）
// ---------------------------------------------------------------
export type ProjectVisit = Tables<"project_visits">

// ---------------------------------------------------------------
// 結論・プロジェクトの出来事（担当L が足した。migration 0015）
// ---------------------------------------------------------------
export type ProjectEvent = Tables<"project_events">

/** 完了にするときに結論が必須の種類（決定・保留）。やることは任意 */
export const CONCLUSION_REQUIRED_KINDS: readonly MainItemKind[] = ["decision", "pending"]

/** 結論の長さの上限（DB の check と同じ） */
export const CONCLUSION_MAX_LENGTH = 2000
// AI セッションから書き込む口（担当M が足した）
// ---------------------------------------------------------------
/** 画面で読める agent_tokens の列（token_hash は列の権限で読めない） */
export type AgentToken = Omit<Tables<"agent_tokens">, "token_hash">

/** agent_tokens を読むときの列（select("*") は token_hash を含むので弾かれる） */
export const AGENT_TOKEN_COLUMNS =
  "id, project_id, name, token_hint, created_by, created_at, last_used_at, revoked_at, revoked_by" as const

/** issue_agent_token の戻り値。token はこのときだけ返る */
export type IssueAgentTokenResult = {
  id: string
  name: string
  token: string
  token_hint: string
  created_at: string
}

// ---------------------------------------------------------------
// 発言から「決まったことにする」（担当G、migration 0021）
// ---------------------------------------------------------------
/** decide_from_message の戻り値 */
export type DecideFromMessageResult = {
  id: string
  /** 置き換えた前の項目（新しく足したときは null） */
  replaced_item_id: string | null
}

/** revert_main_history の戻り値（migration 0028） */
export type RevertMainHistoryResult = {
  /** 取り消しの記録（main_history）の id */
  id: string
  main_item_id: string
  /** 取り消した記録の id */
  reverts_history_id: string
}

/** デモの見本の場面（migration 0023）。projects.demo_scene と create_demo_project の p_scene */
export const DEMO_SCENES = ["sales", "pta", "dev"] as const
export type DemoScene = (typeof DEMO_SCENES)[number]

// ---------------------------------------------------------------
// 反映のお願いの一覧・項目ごとのコメント・ぶつかり（第7周 PB が足した。migration 0029）
// ---------------------------------------------------------------
export type MergeRequestItemComment = Tables<"merge_request_item_comments">
export type MergeRequestConflict = PublicSchema["Functions"]["merge_request_conflicts"]["Returns"][number]
export type MergeRequestChangedSince = PublicSchema["Functions"]["merge_request_changed_since"]["Returns"][number]

/** コメントの長さの上限（DB の check と同じ） */
export const REVIEW_COMMENT_MAX_LENGTH = 2000
