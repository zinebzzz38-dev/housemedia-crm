
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "account_invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_user_id": string | null,"created_at": string,"email": string,"expires_at": string,"id": string,"invited_by": string,"invited_role": Database["public"]['Enums']["app_role"],"revoked_at": string | null,"revoked_by": string | null
                  }
                  Insert: {
                    "accepted_at"?: string | null,"accepted_user_id"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"id"?: string,"invited_by": string,"invited_role"?: Database["public"]['Enums']["app_role"],"revoked_at"?: string | null,"revoked_by"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_user_id"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"id"?: string,"invited_by"?: string,"invited_role"?: Database["public"]['Enums']["app_role"],"revoked_at"?: string | null,"revoked_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "account_invitations_accepted_user_id_fkey"
      columns: ["accepted_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "account_invitations_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "account_invitations_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"client_private": {
                  Row: {
                    "client_id": string,"contact_name": string | null,"email": string | null,"notes": string | null,"phone": string | null,"updated_at": string,"updated_by": string | null
                  }
                  Insert: {
                    "client_id": string,"contact_name"?: string | null,"email"?: string | null,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "client_id"?: string,"contact_name"?: string | null,"email"?: string | null,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_private_client_id_fkey"
      columns: ["client_id"]
isOneToOne: true
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "client_private_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"clients": {
                  Row: {
                    "archived_at": string | null,"archived_by": string | null,"city": string | null,"country_code": string | null,"created_at": string,"created_by": string,"id": string,"name": string,"source_lead_id": string | null,"status": Database["public"]['Enums']["client_status"],"updated_at": string,"website": string | null
                  }
                  Insert: {
                    "archived_at"?: string | null,"archived_by"?: string | null,"city"?: string | null,"country_code"?: string | null,"created_at"?: string,"created_by": string,"id"?: string,"name": string,"source_lead_id"?: string | null,"status"?: Database["public"]['Enums']["client_status"],"updated_at"?: string,"website"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"archived_by"?: string | null,"city"?: string | null,"country_code"?: string | null,"created_at"?: string,"created_by"?: string,"id"?: string,"name"?: string,"source_lead_id"?: string | null,"status"?: Database["public"]['Enums']["client_status"],"updated_at"?: string,"website"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "clients_archived_by_fkey"
      columns: ["archived_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "clients_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "clients_source_lead_id_fkey"
      columns: ["source_lead_id"]
isOneToOne: true
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"follow_ups": {
                  Row: {
                    "assigned_to": string,"completed_at": string | null,"completed_by": string | null,"created_at": string,"created_by": string,"description": string | null,"due_at": string,"id": string,"lead_id": string,"priority": Database["public"]['Enums']["follow_up_priority"],"status": Database["public"]['Enums']["follow_up_status"],"title": string,"type": Database["public"]['Enums']["follow_up_type"],"updated_at": string
                  }
                  Insert: {
                    "assigned_to": string,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by": string,"description"?: string | null,"due_at": string,"id"?: string,"lead_id": string,"priority"?: Database["public"]['Enums']["follow_up_priority"],"status"?: Database["public"]['Enums']["follow_up_status"],"title": string,"type"?: Database["public"]['Enums']["follow_up_type"],"updated_at"?: string
                  }
                  Update: {
                    "assigned_to"?: string,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by"?: string,"description"?: string | null,"due_at"?: string,"id"?: string,"lead_id"?: string,"priority"?: Database["public"]['Enums']["follow_up_priority"],"status"?: Database["public"]['Enums']["follow_up_status"],"title"?: string,"type"?: Database["public"]['Enums']["follow_up_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "follow_ups_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "follow_ups_completed_by_fkey"
      columns: ["completed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "follow_ups_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "follow_ups_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"lead_activities": {
                  Row: {
                    "actor_id": string | null,"body": string | null,"created_at": string,"details": NonNullable<Json>,"follow_up_id": string | null,"id": number,"kind": Database["public"]['Enums']["lead_activity_kind"],"lead_id": string
                  }
                  Insert: {
                    "actor_id"?: string | null,"body"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"follow_up_id"?: string | null,"id"?: never,"kind": Database["public"]['Enums']["lead_activity_kind"],"lead_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"body"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"follow_up_id"?: string | null,"id"?: never,"kind"?: Database["public"]['Enums']["lead_activity_kind"],"lead_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_activities_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lead_activities_follow_up_id_fkey"
      columns: ["follow_up_id"]
isOneToOne: false
      referencedRelation: "follow_ups"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lead_activities_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"lead_collaborators": {
                  Row: {
                    "added_at": string,"added_by": string | null,"lead_id": string,"user_id": string
                  }
                  Insert: {
                    "added_at"?: string,"added_by"?: string | null,"lead_id": string,"user_id": string
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string | null,"lead_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_collaborators_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lead_collaborators_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lead_collaborators_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"lead_stage_history": {
                  Row: {
                    "changed_at": string,"changed_by": string | null,"from_stage": Database["public"]['Enums']["lead_stage"] | null,"id": number,"lead_id": string,"note": string | null,"to_stage": Database["public"]['Enums']["lead_stage"]
                  }
                  Insert: {
                    "changed_at"?: string,"changed_by"?: string | null,"from_stage"?: Database["public"]['Enums']["lead_stage"] | null,"id"?: never,"lead_id": string,"note"?: string | null,"to_stage": Database["public"]['Enums']["lead_stage"]
                  }
                  Update: {
                    "changed_at"?: string,"changed_by"?: string | null,"from_stage"?: Database["public"]['Enums']["lead_stage"] | null,"id"?: never,"lead_id"?: string,"note"?: string | null,"to_stage"?: Database["public"]['Enums']["lead_stage"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_stage_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lead_stage_history_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"leads": {
                  Row: {
                    "archived_at": string | null,"archived_by": string | null,"city": string | null,"company_name": string,"contact_name": string | null,"contract_confirmed_at": string | null,"contract_confirmed_by": string | null,"country_code": string | null,"created_at": string,"created_by": string,"email": string | null,"id": string,"instagram_url": string | null,"last_activity_at": string,"linkedin_url": string | null,"lost_reason": string | null,"next_follow_up_at": string | null,"notes": string | null,"owner_id": string,"phone": string | null,"search_text": string | null,"services": (Database["public"]['Enums']["lead_service"])[],"snapchat_url": string | null,"source": Database["public"]['Enums']["lead_source"] | null,"sourced_by": string | null,"stage": Database["public"]['Enums']["lead_stage"],"tiktok_url": string | null,"updated_at": string,"website": string | null,"x_url": string | null
                  }
                  Insert: {
                    "archived_at"?: string | null,"archived_by"?: string | null,"city"?: string | null,"company_name": string,"contact_name"?: string | null,"contract_confirmed_at"?: string | null,"contract_confirmed_by"?: string | null,"country_code"?: string | null,"created_at"?: string,"created_by": string,"email"?: string | null,"id"?: string,"instagram_url"?: string | null,"last_activity_at"?: string,"linkedin_url"?: string | null,"lost_reason"?: string | null,"next_follow_up_at"?: string | null,"notes"?: string | null,"owner_id": string,"phone"?: string | null,"search_text"?: never,"services"?: (Database["public"]['Enums']["lead_service"])[],"snapchat_url"?: string | null,"source"?: Database["public"]['Enums']["lead_source"] | null,"sourced_by"?: string | null,"stage"?: Database["public"]['Enums']["lead_stage"],"tiktok_url"?: string | null,"updated_at"?: string,"website"?: string | null,"x_url"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"archived_by"?: string | null,"city"?: string | null,"company_name"?: string,"contact_name"?: string | null,"contract_confirmed_at"?: string | null,"contract_confirmed_by"?: string | null,"country_code"?: string | null,"created_at"?: string,"created_by"?: string,"email"?: string | null,"id"?: string,"instagram_url"?: string | null,"last_activity_at"?: string,"linkedin_url"?: string | null,"lost_reason"?: string | null,"next_follow_up_at"?: string | null,"notes"?: string | null,"owner_id"?: string,"phone"?: string | null,"search_text"?: never,"services"?: (Database["public"]['Enums']["lead_service"])[],"snapchat_url"?: string | null,"source"?: Database["public"]['Enums']["lead_source"] | null,"sourced_by"?: string | null,"stage"?: Database["public"]['Enums']["lead_stage"],"tiktok_url"?: string | null,"updated_at"?: string,"website"?: string | null,"x_url"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "leads_archived_by_fkey"
      columns: ["archived_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leads_contract_confirmed_by_fkey"
      columns: ["contract_confirmed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leads_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leads_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leads_sourced_by_fkey"
      columns: ["sourced_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "activated_at": string | null,"activated_by": string | null,"created_at": string,"deactivated_at": string | null,"deactivated_by": string | null,"email": string | null,"full_name": string,"id": string,"invited_by": string | null,"preferred_locale": Database["public"]['Enums']["app_locale"],"status": Database["public"]['Enums']["account_status"],"updated_at": string
                  }
                  Insert: {
                    "activated_at"?: string | null,"activated_by"?: string | null,"created_at"?: string,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"email"?: string | null,"full_name"?: string,"id": string,"invited_by"?: string | null,"preferred_locale"?: Database["public"]['Enums']["app_locale"],"status"?: Database["public"]['Enums']["account_status"],"updated_at"?: string
                  }
                  Update: {
                    "activated_at"?: string | null,"activated_by"?: string | null,"created_at"?: string,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"email"?: string | null,"full_name"?: string,"id"?: string,"invited_by"?: string | null,"preferred_locale"?: Database["public"]['Enums']["app_locale"],"status"?: Database["public"]['Enums']["account_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_activated_by_fkey"
      columns: ["activated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_deactivated_by_fkey"
      columns: ["deactivated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "profiles_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "brief": string | null,"client_id": string,"created_at": string,"created_by": string,"due_date": string | null,"id": string,"name": string,"start_date": string | null,"status": Database["public"]['Enums']["project_status"],"updated_at": string
                  }
                  Insert: {
                    "brief"?: string | null,"client_id": string,"created_at"?: string,"created_by": string,"due_date"?: string | null,"id"?: string,"name": string,"start_date"?: string | null,"status"?: Database["public"]['Enums']["project_status"],"updated_at"?: string
                  }
                  Update: {
                    "brief"?: string | null,"client_id"?: string,"created_at"?: string,"created_by"?: string,"due_date"?: string | null,"id"?: string,"name"?: string,"start_date"?: string | null,"status"?: Database["public"]['Enums']["project_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"task_events": {
                  Row: {
                    "actor_id": string | null,"body": string | null,"created_at": string,"details": NonNullable<Json>,"id": number,"kind": Database["public"]['Enums']["task_event_kind"],"task_id": string
                  }
                  Insert: {
                    "actor_id"?: string | null,"body"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: never,"kind": Database["public"]['Enums']["task_event_kind"],"task_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"body"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"id"?: never,"kind"?: Database["public"]['Enums']["task_event_kind"],"task_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_events_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"task_links": {
                  Row: {
                    "added_at": string,"added_by": string,"id": string,"kind": Database["public"]['Enums']["task_link_kind"],"label": string | null,"removed_at": string | null,"removed_by": string | null,"task_id": string,"url": string
                  }
                  Insert: {
                    "added_at"?: string,"added_by": string,"id"?: string,"kind": Database["public"]['Enums']["task_link_kind"],"label"?: string | null,"removed_at"?: string | null,"removed_by"?: string | null,"task_id": string,"url": string
                  }
                  Update: {
                    "added_at"?: string,"added_by"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["task_link_kind"],"label"?: string | null,"removed_at"?: string | null,"removed_by"?: string | null,"task_id"?: string,"url"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "task_links_added_by_fkey"
      columns: ["added_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_links_removed_by_fkey"
      columns: ["removed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "task_links_task_id_fkey"
      columns: ["task_id"]
isOneToOne: false
      referencedRelation: "tasks"
      referencedColumns: ["id"]
    }
                  ]
                },"tasks": {
                  Row: {
                    "approved_at": string | null,"assigned_to": string,"blocked_reason": string | null,"brief": string | null,"changes_source": Database["public"]['Enums']["feedback_source"] | null,"created_at": string,"created_by": string,"delivered_at": string | null,"delivery_url": string | null,"due_date": string | null,"id": string,"kind": Database["public"]['Enums']["task_kind"],"project_id": string,"status": Database["public"]['Enums']["task_status"],"title": string,"updated_at": string
                  }
                  Insert: {
                    "approved_at"?: string | null,"assigned_to": string,"blocked_reason"?: string | null,"brief"?: string | null,"changes_source"?: Database["public"]['Enums']["feedback_source"] | null,"created_at"?: string,"created_by": string,"delivered_at"?: string | null,"delivery_url"?: string | null,"due_date"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["task_kind"],"project_id": string,"status"?: Database["public"]['Enums']["task_status"],"title": string,"updated_at"?: string
                  }
                  Update: {
                    "approved_at"?: string | null,"assigned_to"?: string,"blocked_reason"?: string | null,"brief"?: string | null,"changes_source"?: Database["public"]['Enums']["feedback_source"] | null,"created_at"?: string,"created_by"?: string,"delivered_at"?: string | null,"delivery_url"?: string | null,"due_date"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["task_kind"],"project_id"?: string,"status"?: Database["public"]['Enums']["task_status"],"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tasks_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tasks_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"user_roles": {
                  Row: {
                    "granted_at": string,"granted_by": string | null,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  Insert: {
                    "granted_at"?: string,"granted_by"?: string | null,"role": Database["public"]['Enums']["app_role"],"user_id": string
                  }
                  Update: {
                    "granted_at"?: string,"granted_by"?: string | null,"role"?: Database["public"]['Enums']["app_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_roles_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_roles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "cancel_task":
{ Args: { "reason": string,"task": string }; Returns: undefined
                           },
"change_lead_stage":
{ Args: { "lead": string,"new_stage": Database["public"]['Enums']["lead_stage"],"note"?: string }; Returns: undefined
                           },
"convert_lead_to_client":
{ Args: { "lead": string }; Returns: {
              "client_id": string,"created": boolean
            }[]
                           },
"deliver_task":
{ Args: { "note"?: string,"task": string,"url": string }; Returns: undefined
                           },
"lead_stage_counts":
{ Args: { "include_archived"?: boolean }; Returns: {
              "stage": Database["public"]['Enums']["lead_stage"],"total": number
            }[]
                           },
"record_client_decision":
{ Args: { "decision": string,"note": string,"task": string }; Returns: undefined
                           },
"reopen_task":
{ Args: { "reason": string,"source": Database["public"]['Enums']["feedback_source"],"task": string }; Returns: undefined
                           },
"review_task":
{ Args: { "decision": string,"note"?: string,"task": string }; Returns: undefined
                           },
"set_delivery_link":
{ Args: { "reason": string,"task": string,"url": string }; Returns: undefined
                           },
"set_task_blocked":
{ Args: { "reason": string,"task": string }; Returns: undefined
                           },
"start_task":
{ Args: { "task": string }; Returns: undefined
                           },
"submit_task":
{ Args: { "note"?: string,"task": string }; Returns: undefined
                           }
          }
          Enums: {
            "account_status": "pending"|"active"|"deactivated","app_locale": "en"|"ar","app_role": "admin"|"strategist"|"project_manager"|"member","client_status": "active"|"paused"|"former","feedback_source": "internal"|"client","follow_up_priority": "low"|"normal"|"high","follow_up_status": "pending"|"in_progress"|"completed"|"cancelled","follow_up_type": "call"|"email"|"meeting"|"message"|"other","lead_activity_kind": "created"|"note"|"stage_changed"|"owner_changed"|"archived"|"restored"|"follow_up_completed"|"contract_confirmed"|"converted_to_client","lead_service": "social_media_management"|"content_creation"|"photography_video"|"paid_advertising"|"branding"|"website"|"marketing_audit","lead_source": "referral"|"instagram"|"x"|"linkedin"|"tiktok"|"snapchat"|"website"|"google_maps"|"cold_outreach"|"event"|"other","lead_stage": "new"|"contacted"|"interested"|"meeting"|"proposal"|"negotiation"|"won"|"lost","project_status": "active"|"on_hold"|"completed"|"cancelled","task_event_kind": "comment"|"status_changed"|"internal_approved"|"changes_requested"|"client_approved"|"delivered"|"delivery_link_changed"|"reopened"|"blocked"|"unblocked"|"reassigned"|"links_changed","task_kind": "script"|"design"|"video"|"copy"|"other","task_link_kind": "reference"|"draft","task_status": "todo"|"in_progress"|"internal_review"|"changes_requested"|"client_review"|"approved"|"delivered"|"cancelled"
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
  "public": {
          Enums: {
            "account_status": ["pending", "active", "deactivated"],"app_locale": ["en", "ar"],"app_role": ["admin", "strategist", "project_manager", "member"],"client_status": ["active", "paused", "former"],"feedback_source": ["internal", "client"],"follow_up_priority": ["low", "normal", "high"],"follow_up_status": ["pending", "in_progress", "completed", "cancelled"],"follow_up_type": ["call", "email", "meeting", "message", "other"],"lead_activity_kind": ["created", "note", "stage_changed", "owner_changed", "archived", "restored", "follow_up_completed", "contract_confirmed", "converted_to_client"],"lead_service": ["social_media_management", "content_creation", "photography_video", "paid_advertising", "branding", "website", "marketing_audit"],"lead_source": ["referral", "instagram", "x", "linkedin", "tiktok", "snapchat", "website", "google_maps", "cold_outreach", "event", "other"],"lead_stage": ["new", "contacted", "interested", "meeting", "proposal", "negotiation", "won", "lost"],"project_status": ["active", "on_hold", "completed", "cancelled"],"task_event_kind": ["comment", "status_changed", "internal_approved", "changes_requested", "client_approved", "delivered", "delivery_link_changed", "reopened", "blocked", "unblocked", "reassigned", "links_changed"],"task_kind": ["script", "design", "video", "copy", "other"],"task_link_kind": ["reference", "draft"],"task_status": ["todo", "in_progress", "internal_review", "changes_requested", "client_review", "approved", "delivered", "cancelled"]
          }
        }
} as const
