<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ActionItemEvent extends Model
{
    use BelongsToTenant;

    public $timestamps = false;

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'action_item_id',
        'actor_user_id',
        'event_action',
        'from_status',
        'to_status',
        'from_user_id',
        'to_user_id',
        'note',
        'created_at',
    ];

    protected $casts = [
        'branch_id' => 'integer',
        'action_item_id' => 'integer',
        'actor_user_id' => 'integer',
        'from_user_id' => 'integer',
        'to_user_id' => 'integer',
        'created_at' => 'datetime',
    ];

    public function actionItem(): BelongsTo
    {
        return $this->belongsTo(ActionItem::class, 'action_item_id');
    }

    public function actorUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_user_id');
    }

    public function fromUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'from_user_id');
    }

    public function toUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'to_user_id');
    }
}
