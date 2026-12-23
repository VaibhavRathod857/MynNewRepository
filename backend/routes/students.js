const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Allocation = require('../models/Allocation');
const { authorize } = require('../middleware/auth');
const { ztfProtected } = require('../middleware/ztf');

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// @route   GET /api/students
// @desc    Get all registered students with their allocation status
// @access  Private (Warden only)
router.get('/', ...ztfProtected('students', 'list'), authorize('warden'), async (req, res) => {
  try {
    const { search } = req.query;

    let query = { role: 'student' };
    if (typeof search === 'string' && search.trim() !== '') {
      const escaped = escapeRegex(search.trim().slice(0, 64));
      query.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { studentId: { $regex: escaped, $options: 'i' } },
        { email: { $regex: escaped, $options: 'i' } },
      ];
    }

    const students = await User.find(query).select('-password').sort({ createdAt: -1 });

    // Fetch active allocations for these students
    const activeAllocations = await Allocation.find({
      student: { $in: students.map((s) => s._id) },
      status: 'Active',
    }).populate('room');

    const allocationMap = {};
    activeAllocations.forEach((a) => {
      allocationMap[a.student.toString()] = a;
    });

    const studentsWithAlloc = students.map((student) => {
      const alloc = allocationMap[student._id.toString()];
      return {
        ...student._doc,
        isAllocated: !!alloc,
        allocation: alloc || null,
      };
    });

    return res.status(200).json({
      success: true,
      count: studentsWithAlloc.length,
      students: studentsWithAlloc,
    });
  } catch (error) {
    console.error('Error fetching students:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve students list.',
    });
  }
});

module.exports = router;
