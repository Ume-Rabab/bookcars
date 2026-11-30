import React from 'react'
import * as bookcarsTypes from ':bookcars-types'
import * as helper from '@/utils/helper'

import '@/assets/css/supplier-badge.css'

interface SupplierBadgeProps {
    supplier: bookcarsTypes.User
}

const SupplierBadge = ({ supplier }: SupplierBadgeProps) => {
    const initials = (supplier?.fullName || 'SR')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() || '')
        .join('')

    return supplier && (
        <div className="supplier-badge" title={supplier.fullName}>
            <span
                className="supplier-badge-logo"
                style={{
                    position: 'relative',
                    overflow: 'hidden',
                    borderRadius: 6,
                    background: 'linear-gradient(135deg, #059669, #0F172A)',
                    color: '#fff',
                    fontSize: 10,
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                }}
            >
                {initials}
                {supplier.avatar && (
                    <img
                        src={helper.getUserAvatarUrl(supplier.avatar)}
                        alt=""
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                        onError={(e) => { e.currentTarget.style.display = 'none' }}
                    />
                )}
            </span>
            <a href={`/supplier?c=${supplier._id}`} className="supplier-badge-info">
                {supplier.fullName}
            </a>
        </div>
    )
}

export default SupplierBadge
