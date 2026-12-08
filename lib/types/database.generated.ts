
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "agent_token_usage": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"token_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"kind": string,"token_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"token_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_token_usage_token_id_fkey"
      columns: ["token_id"]
isOneToOne: false
      referencedRelation: "agent_tokens"
      referencedColumns: ["id"]
    }
                  ]
                },"agent_tokens": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"last_used_at": string | null,"name": string,"project_id": string,"revoked_at": string | null,"revoked_by": string | null,"token_hash": string,"token_hint": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"last_used_at"?: string | null,"name": string,"project_id": string,"revoked_at"?: string | null,"revoked_by"?: string | null,"token_hash": string,"token_hint": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"last_used_at"?: string | null,"name"?: string,"project_id"?: string,"revoked_at"?: string | null,"revoked_by"?: string | null,"token_hash"?: string,"token_hint"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agent_tokens_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agent_tokens_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "agent_tokens_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_usage": {
                  Row: {
                    "cost_usd": number | null,"created_at": string,"id": string,"input_tokens": number | null,"kind": string,"model": string | null,"output_tokens": number | null,"project_id": string | null,"provider": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cost_usd"?: number | null,"created_at"?: string,"id"?: string,"input_tokens"?: number | null,"kind": string,"model"?: string | null,"output_tokens"?: number | null,"project_id"?: string | null,"provider"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "cost_usd"?: number | null,"created_at"?: string,"id"?: string,"input_tokens"?: number | null,"kind"?: string,"model"?: string | null,"output_tokens"?: number | null,"project_id"?: string | null,"provider"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_usage_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_usage_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"branch_reads": {
                  Row: {
                    "branch_id": string,"last_read_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "branch_id": string,"last_read_at"?: string,"user_id": string
                  }
                  Update: {
                    "branch_id"?: string,"last_read_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "branch_reads_branch_id_fkey"
      columns: ["branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "branch_reads_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"branches": {
                  Row: {
                    "agent_token_id": string | null,"created_at": string,"created_by": string | null,"id": string,"last_message_at": string | null,"origin": Database["public"]['Enums']["branch_origin"],"parent_main_item_id": string | null,"project_id": string,"state": Database["public"]['Enums']["branch_state"],"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_token_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"last_message_at"?: string | null,"origin"?: Database["public"]['Enums']["branch_origin"],"parent_main_item_id"?: string | null,"project_id": string,"state"?: Database["public"]['Enums']["branch_state"],"title": string
                  }
                  Update: {
                    "agent_token_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"last_message_at"?: string | null,"origin"?: Database["public"]['Enums']["branch_origin"],"parent_main_item_id"?: string | null,"project_id"?: string,"state"?: Database["public"]['Enums']["branch_state"],"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "branches_agent_token_id_fkey"
      columns: ["agent_token_id"]
isOneToOne: false
      referencedRelation: "agent_tokens"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "branches_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "branches_parent_main_item_id_project_id_fkey"
      columns: ["parent_main_item_id","project_id"]
isOneToOne: false
      referencedRelation: "main_items"
      referencedColumns: ["id","project_id"]
    },{
      foreignKeyName: "branches_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"demo_partner_invites": {
                  Row: {
                    "code_hash": string,"created_at": string,"expires_at": string,"owner_id": string,"project_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code_hash": string,"created_at"?: string,"expires_at": string,"owner_id": string,"project_id": string
                  }
                  Update: {
                    "code_hash"?: string,"created_at"?: string,"expires_at"?: string,"owner_id"?: string,"project_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "demo_partner_invites_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"demo_partners": {
                  Row: {
                    "created_at": string,"owner_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"owner_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"owner_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"main_history": {
                  Row: {
                    "after": Json | null,"before": Json | null,"changed_by": string | null,"created_at": string,"id": string,"main_item_id": string | null,"manual": boolean,"merge_request_id": string | null,"op": Database["public"]['Enums']["merge_op"],"project_id": string,"reverts_history_id": string | null,"source_message_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "after"?: Json | null,"before"?: Json | null,"changed_by"?: string | null,"created_at"?: string,"id"?: string,"main_item_id"?: string | null,"manual"?: boolean,"merge_request_id"?: string | null,"op": Database["public"]['Enums']["merge_op"],"project_id": string,"reverts_history_id"?: string | null,"source_message_id"?: string | null
                  }
                  Update: {
                    "after"?: Json | null,"before"?: Json | null,"changed_by"?: string | null,"created_at"?: string,"id"?: string,"main_item_id"?: string | null,"manual"?: boolean,"merge_request_id"?: string | null,"op"?: Database["public"]['Enums']["merge_op"],"project_id"?: string,"reverts_history_id"?: string | null,"source_message_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "main_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "main_history_main_item_id_fkey"
      columns: ["main_item_id"]
isOneToOne: false
      referencedRelation: "main_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "main_history_merge_request_id_fkey"
      columns: ["merge_request_id"]
isOneToOne: false
      referencedRelation: "merge_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "main_history_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "main_history_source_message_id_fkey"
      columns: ["source_message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    }
                  ]
                },"main_items": {
                  Row: {
                    "assignee_id": string | null,"ball_holder_id": string | null,"body": string,"conclusion": string | null,"created_at": string,"due_date": string | null,"id": string,"kind": Database["public"]['Enums']["main_item_kind"],"next_review_date": string | null,"project_id": string,"replaces_item_id": string | null,"source_branch_id": string | null,"source_message_id": string | null,"status": Database["public"]['Enums']["main_item_status"],"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assignee_id"?: string | null,"ball_holder_id"?: string | null,"body"?: string,"conclusion"?: string | null,"created_at"?: string,"due_date"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["main_item_kind"],"next_review_date"?: string | null,"project_id": string,"replaces_item_id"?: string | null,"source_branch_id"?: string | null,"source_message_id"?: string | null,"status"?: Database["public"]['Enums']["main_item_status"],"title": string,"updated_at"?: string
                  }
                  Update: {
                    "assignee_id"?: string | null,"ball_holder_id"?: string | null,"body"?: string,"conclusion"?: string | null,"created_at"?: string,"due_date"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["main_item_kind"],"next_review_date"?: string | null,"project_id"?: string,"replaces_item_id"?: string | null,"source_branch_id"?: string | null,"source_message_id"?: string | null,"status"?: Database["public"]['Enums']["main_item_status"],"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "main_items_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "main_items_ball_holder_id_fkey"
      columns: ["ball_holder_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "main_items_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "main_items_replaces_item_fkey"
      columns: ["replaces_item_id","project_id"]
isOneToOne: false
      referencedRelation: "main_items"
      referencedColumns: ["id","project_id"]
    },{
      foreignKeyName: "main_items_source_branch_fkey"
      columns: ["source_branch_id","project_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["id","project_id"]
    },{
      foreignKeyName: "main_items_source_message_fkey"
      columns: ["source_message_id"]
isOneToOne: false
      referencedRelation: "messages"
      referencedColumns: ["id"]
    }
                  ]
                },"merge_request_item_comments": {
                  Row: {
                    "body": string,"created_at": string,"id": string,"merge_request_item_id": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"id"?: string,"merge_request_item_id": string,"user_id"?: string | null
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"id"?: string,"merge_request_item_id"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "merge_request_item_comments_merge_request_item_id_fkey"
      columns: ["merge_request_item_id"]
isOneToOne: false
      referencedRelation: "merge_request_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "merge_request_item_comments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"merge_request_items": {
                  Row: {
                    "agent_token_id": string | null,"assignee_id": string | null,"ball_holder_id": string | null,"body": string | null,"conclusion": string | null,"due_date": string | null,"from_ai": boolean,"id": string,"kind": Database["public"]['Enums']["main_item_kind"] | null,"merge_request_id": string,"next_review_date": string | null,"op": Database["public"]['Enums']["merge_op"],"source_message_ids": (string)[],"target_main_item_id": string | null,"title": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_token_id"?: string | null,"assignee_id"?: string | null,"ball_holder_id"?: string | null,"body"?: string | null,"conclusion"?: string | null,"due_date"?: string | null,"from_ai"?: boolean,"id"?: string,"kind"?: Database["public"]['Enums']["main_item_kind"] | null,"merge_request_id": string,"next_review_date"?: string | null,"op": Database["public"]['Enums']["merge_op"],"source_message_ids"?: (string)[],"target_main_item_id"?: string | null,"title"?: string | null
                  }
                  Update: {
                    "agent_token_id"?: string | null,"assignee_id"?: string | null,"ball_holder_id"?: string | null,"body"?: string | null,"conclusion"?: string | null,"due_date"?: string | null,"from_ai"?: boolean,"id"?: string,"kind"?: Database["public"]['Enums']["main_item_kind"] | null,"merge_request_id"?: string,"next_review_date"?: string | null,"op"?: Database["public"]['Enums']["merge_op"],"source_message_ids"?: (string)[],"target_main_item_id"?: string | null,"title"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "merge_request_items_agent_token_id_fkey"
      columns: ["agent_token_id"]
isOneToOne: false
      referencedRelation: "agent_tokens"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "merge_request_items_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "merge_request_items_ball_holder_id_fkey"
      columns: ["ball_holder_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "merge_request_items_merge_request_id_fkey"
      columns: ["merge_request_id"]
isOneToOne: false
      referencedRelation: "merge_requests"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "merge_request_items_target_main_item_id_fkey"
      columns: ["target_main_item_id"]
isOneToOne: false
      referencedRelation: "main_items"
      referencedColumns: ["id"]
    }
                  ]
                },"merge_requests": {
                  Row: {
                    "agent_token_id": string | null,"branch_id": string,"created_at": string,"created_by": string | null,"id": string,"merged_at": string | null,"merged_by": string | null,"opened_at": string | null,"rejected_at": string | null,"rejected_by": string | null,"status": Database["public"]['Enums']["merge_request_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_token_id"?: string | null,"branch_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"merged_at"?: string | null,"merged_by"?: string | null,"opened_at"?: string | null,"rejected_at"?: string | null,"rejected_by"?: string | null,"status"?: Database["public"]['Enums']["merge_request_status"]
                  }
                  Update: {
                    "agent_token_id"?: string | null,"branch_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"merged_at"?: string | null,"merged_by"?: string | null,"opened_at"?: string | null,"rejected_at"?: string | null,"rejected_by"?: string | null,"status"?: Database["public"]['Enums']["merge_request_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "merge_requests_agent_token_id_fkey"
      columns: ["agent_token_id"]
isOneToOne: false
      referencedRelation: "agent_tokens"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "merge_requests_branch_id_fkey"
      columns: ["branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "merge_requests_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "merge_requests_merged_by_fkey"
      columns: ["merged_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "merge_requests_rejected_by_fkey"
      columns: ["rejected_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "agent_token_id": string | null,"body": string,"branch_id": string,"created_at": string,"id": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "agent_token_id"?: string | null,"body": string,"branch_id": string,"created_at"?: string,"id"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "agent_token_id"?: string | null,"body"?: string,"branch_id"?: string,"created_at"?: string,"id"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_agent_token_id_fkey"
      columns: ["agent_token_id"]
isOneToOne: false
      referencedRelation: "agent_tokens"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_branch_id_fkey"
      columns: ["branch_id"]
isOneToOne: false
      referencedRelation: "branches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "messages_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"display_name": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name"?: string,"id": string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string,"id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"project_events": {
                  Row: {
                    "created_at": string,"detail": NonNullable<Json>,"id": string,"kind": string,"project_id": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"detail"?: NonNullable<Json>,"id"?: string,"kind": string,"project_id": string,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"detail"?: NonNullable<Json>,"id"?: string,"kind"?: string,"project_id"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_events_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_events_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"project_members": {
                  Row: {
                    "created_at": string,"project_id": string,"role": Database["public"]['Enums']["member_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"project_id": string,"role"?: Database["public"]['Enums']["member_role"],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"project_id"?: string,"role"?: Database["public"]['Enums']["member_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_members_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"project_visits": {
                  Row: {
                    "last_seen_at": string,"project_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "last_seen_at"?: string,"project_id": string,"user_id": string
                  }
                  Update: {
                    "last_seen_at"?: string,"project_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_visits_project_id_user_id_fkey"
      columns: ["project_id","user_id"]
isOneToOne: true
      referencedRelation: "project_members"
      referencedColumns: ["project_id","user_id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "created_at": string,"created_by": string | null,"demo_scene": string | null,"id": string,"is_demo": boolean,"name": string,"stale_after_days": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"demo_scene"?: string | null,"id"?: string,"is_demo"?: boolean,"name": string,"stale_after_days"?: number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"demo_scene"?: string | null,"id"?: string,"is_demo"?: boolean,"name"?: string,"stale_after_days"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"signup_allowlist": {
                  Row: {
                    "created_at": string,"email": string,"note": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"note"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"note"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "add_candidates_to_draft":
{ Args: { "p_branch_id": string,"p_items": Json }; Returns: Json
                           },
"add_member_by_email":
{ Args: { "p_email": string,"p_project_id": string }; Returns: Json
                           },
"agent_add_draft_items":
{ Args: { "p_branch_id": string,"p_items": Json,"p_limit": number,"p_token_hash": string }; Returns: Json
                           },
"agent_create_branch":
{ Args: { "p_body"?: string,"p_limit": number,"p_parent_main_item_id"?: string,"p_title": string,"p_token_hash": string }; Returns: Json
                           },
"agent_get_context":
{ Args: { "p_limit": number,"p_token_hash": string }; Returns: Json
                           },
"agent_post_message":
{ Args: { "p_body": string,"p_branch_id": string,"p_limit": number,"p_token_hash": string }; Returns: Json
                           },
"ai_cost_today":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"branch_unread_counts":
{ Args: { "p_project_id": string }; Returns: {
              "branch_id": string,"unread": number
            }[]
                           },
"can_access_branch":
{ Args: { "p_branch_id": string }; Returns: boolean
                           },
"can_access_merge_request":
{ Args: { "p_merge_request_id": string }; Returns: boolean
                           },
"can_access_merge_request_item":
{ Args: { "p_item_id": string }; Returns: boolean
                           },
"claude_cost_since":
{ Args: { "p_since": string }; Returns: number
                           },
"create_demo_project":
{ Args: { "p_scene"?: string }; Returns: string
                           },
"decide_from_message":
{ Args: { "p_body"?: string,"p_kind"?: Database["public"]['Enums']["main_item_kind"],"p_message_id": string,"p_replace_item_id"?: string,"p_title": string }; Returns: Json
                           },
"demo_align_history":
{ Args: { "p_project_id": string }; Returns: undefined
                           },
"demo_mark_agent_request":
{ Args: { "p_project_id": string,"p_uid": string }; Returns: undefined
                           },
"demo_seed_dev":
{ Args: { "p_now": string,"p_project_id": string,"p_uid": string }; Returns: undefined
                           },
"demo_seed_pta":
{ Args: { "p_now": string,"p_project_id": string,"p_uid": string }; Returns: undefined
                           },
"demo_seed_sales":
{ Args: { "p_now": string,"p_project_id": string,"p_uid": string }; Returns: undefined
                           },
"hook_before_user_created":
{ Args: { "event": Json }; Returns: Json
                           },
"import_meeting":
{ Args: { "p_chunks": (string)[],"p_parent_main_item_id": string,"p_project_id": string,"p_title": string }; Returns: string
                           },
"is_anonymous_user":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_project_member":
{ Args: { "p_project_id": string }; Returns: boolean
                           },
"is_project_owner":
{ Args: { "p_project_id": string }; Returns: boolean
                           },
"issue_agent_token":
{ Args: { "p_name": string,"p_project_id": string }; Returns: Json
                           },
"issue_demo_partner_code":
{ Args: { "p_project_id": string }; Returns: string
                           },
"join_demo_project":
{ Args: { "p_code": string }; Returns: string
                           },
"mark_branch_read":
{ Args: { "p_branch_id": string }; Returns: undefined
                           },
"merge_merge_request":
{ Args: { "p_merge_request_id": string }; Returns: Json
                           },
"merge_request_changed_since":
{ Args: { "p_merge_request_id": string }; Returns: {
              "by_merge_request_id": string,"changed_at": string,"history_id": string,"main_item_id": string,"op": Database["public"]['Enums']["merge_op"]
            }[]
                           },
"merge_request_conflicts":
{ Args: { "p_project_id": string }; Returns: {
              "branch_id": string,"main_item_id": string,"merge_request_id": string,"merge_request_item_id": string,"op": Database["public"]['Enums']["merge_op"],"status": Database["public"]['Enums']["merge_request_status"]
            }[]
                           },
"merge_request_item_is_active":
{ Args: { "p_item_id": string }; Returns: boolean
                           },
"open_merge_request":
{ Args: { "p_merge_request_id": string }; Returns: Json
                           },
"quick_update_main_item":
{ Args: { "p_ball_holder_id"?: string,"p_clear_ball_holder"?: boolean,"p_clear_next_review_date"?: boolean,"p_conclusion"?: string,"p_item_id": string,"p_next_review_date"?: string,"p_status"?: Database["public"]['Enums']["main_item_status"] }; Returns: Json
                           },
"record_ai_cost":
{ Args: { "p_cost_usd": number,"p_input_tokens": number,"p_model": string,"p_output_tokens": number,"p_usage_id": string }; Returns: Json
                           },
"redo_ai_draft":
{ Args: { "p_branch_id": string,"p_items": Json }; Returns: Json
                           },
"reject_merge_request":
{ Args: { "p_merge_request_id": string }; Returns: Json
                           },
"reserve_ai_usage":
{ Args: { "p_kind": string,"p_limit": number,"p_project_id": string,"p_provider"?: string }; Returns: Json
                           },
"revert_main_history":
{ Args: { "p_history_id": string }; Returns: Json
                           },
"reset_demo_project":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"revoke_agent_token":
{ Args: { "p_token_id": string }; Returns: Json
                           },
"shares_project_with":
{ Args: { "p_user_id": string }; Returns: boolean
                           },
"touch_project_visit":
{ Args: { "p_project_id": string }; Returns: string
                           }
          }
          Enums: {
            "branch_origin": "chat"|"meeting","branch_state": "discussing"|"merge_pending"|"merged"|"stale"|"closed","main_item_kind": "decision"|"task"|"pending","main_item_status": "open"|"done"|"superseded","member_role": "owner"|"member","merge_op": "add"|"update"|"close","merge_request_status": "draft"|"open"|"merged"|"rejected"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "branch_origin": ["chat", "meeting"],"branch_state": ["discussing", "merge_pending", "merged", "stale", "closed"],"main_item_kind": ["decision", "task", "pending"],"main_item_status": ["open", "done", "superseded"],"member_role": ["owner", "member"],"merge_op": ["add", "update", "close"],"merge_request_status": ["draft", "open", "merged", "rejected"]
          }
        }
} as const
